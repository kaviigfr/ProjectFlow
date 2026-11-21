package com.projectflow.backend.chat;

import com.projectflow.backend.api.ApiException;
import com.projectflow.backend.collaboration.CollaborationService;
import jakarta.annotation.PreDestroy;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/** One bounded organization stream per browser, no bearer tokens or message bodies in events.
 * REST rechecks scope on each invalidation. DB observation supports multiple API instances;
 * ephemeral typing is instance-local (no Redis infrastructure is required).
 */
@Component
public class ChatEvents {
    private final ChatService chats;private final CollaborationService notifications;private final JdbcTemplate db;
    private record Connection(UUID org,UUID user,Instant deadline,SseEmitter emitter) {}
    private record Typing(UUID org,UUID conversation,UUID user,long at) {}
    private final Map<UUID,Connection> connections=new ConcurrentHashMap<>();
    private final Map<String,Typing> typing=new ConcurrentHashMap<>();
    private final Map<UUID,String> last=new ConcurrentHashMap<>();
    public ChatEvents(ChatService chats,CollaborationService notifications,JdbcTemplate db){this.chats=chats;this.notifications=notifications;this.db=db;}
    public synchronized SseEmitter subscribe(UUID org,UUID user,Instant expiry) {
        if(expiry==null||!expiry.isAfter(Instant.now()))throw new ApiException(HttpStatus.UNAUTHORIZED,"SESSION_EXPIRED","Sign in again.");
        chats.revision(org,user);
        if(connections.size()>=64||connections.values().stream().filter(c->c.user.equals(user)).count()>=4)throw new ApiException(HttpStatus.TOO_MANY_REQUESTS,"STREAM_LIMIT","Too many messaging connections.");
        var e=new SseEmitter(35000L);UUID id=UUID.randomUUID();Instant deadline=expiry.isBefore(Instant.now().plusSeconds(30))?expiry:Instant.now().plusSeconds(30);
        connections.put(id,new Connection(org,user,deadline,e));Runnable close=()->{connections.remove(id);last.remove(id);};
        e.onCompletion(close);e.onTimeout(()->{close.run();e.complete();});e.onError(x->close.run());
        return e;
    }
    public synchronized void typing(UUID org,UUID c,UUID actor) {
        chats.authorizeTyping(org,c,actor);long now=System.nanoTime();typing.entrySet().removeIf(e->now-e.getValue().at>6_000_000_000L);
        String key=org+":"+c+":"+actor;Typing old=typing.get(key);
        if(old!=null&&now-old.at<2_000_000_000L)return;
        if(typing.size()>=512&&!typing.containsKey(key))return;
        typing.put(key,new Typing(org,c,actor,now));
    }
    @Scheduled(fixedDelay=2000) public void publish() {
        long now=System.nanoTime();typing.entrySet().removeIf(e->now-e.getValue().at>6_000_000_000L);
        connections.forEach((id,c)->{
            try {
                if(!Instant.now().isBefore(c.deadline)){c.emitter.complete();connections.remove(id);last.remove(id);return;}
                String revision=chats.revision(c.org,c.user); // Re-authorize on EVERY tick, including revocation.
                var candidates=typing.values().stream().filter(t->t.org.equals(c.org)&&!t.user.equals(c.user)).toList();
                var names=new ArrayList<Map<String,String>>();
                if(!candidates.isEmpty()) {
                    // One scoped query per stream, not one authorization round trip per typist.
                    var args=new ArrayList<Object>();args.add(c.user);args.add(c.org);
                    for(Typing t:candidates){args.add(t.conversation);args.add(t.user);}
                    String tuples=String.join(",",Collections.nCopies(candidates.size(),"(?::uuid,?::uuid)"));
                    names.addAll(db.query("SELECT DISTINCT ch.id,u.full_name FROM projectflow.chat_conversations ch "
                      +"JOIN projectflow.chat_participants recipient ON recipient.organization_id=ch.organization_id AND recipient.conversation_id=ch.id AND recipient.user_id=? "
                      +"JOIN projectflow.chat_participants sender ON sender.organization_id=ch.organization_id AND sender.conversation_id=ch.id "
                      +"JOIN projectflow.organization_memberships membership ON membership.organization_id=ch.organization_id AND membership.user_id=sender.user_id "
                      +"JOIN projectflow.app_users u ON u.id=sender.user_id WHERE ch.organization_id=? AND ch.archived_at IS NULL "
                      +"AND (ch.id,sender.user_id) IN (VALUES "+tuples+")",
                      (r,n)->Map.of("conversationId",r.getObject(1,UUID.class).toString(),"name",r.getString(2)),args.toArray()));
                }
                names.sort(Comparator.comparing(v->v.get("conversationId")+v.get("name")));
                String value=revision+":"+notifications.unread(c.org,c.user).count()+":"+names;
                String digest=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
                if(!digest.equals(last.put(id,digest)))c.emitter.send(SseEmitter.event().name("change").id(digest).data(Map.of("typing",names)));
                else c.emitter.send(SseEmitter.event().comment("heartbeat"));
            }catch(Exception ignored){connections.remove(id);last.remove(id);c.emitter.complete();}
        });
    }
    @PreDestroy public void stop(){connections.values().forEach(c->c.emitter.complete());connections.clear();typing.clear();last.clear();}
}
