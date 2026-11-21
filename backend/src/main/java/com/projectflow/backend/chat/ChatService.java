package com.projectflow.backend.chat;

import com.projectflow.backend.api.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Isolation;
import java.time.OffsetDateTime;
import java.util.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/** All mutation paths acquire the organization fence before membership/channel checks. */
@Service
@Transactional(readOnly=true,isolation=Isolation.REPEATABLE_READ)
public class ChatService {
    private final JdbcTemplate db;
    private final ChatRepository legacy;
    public ChatService(JdbcTemplate db, ChatRepository legacy) { this.db=db;this.legacy=legacy; }
    public record Conversation(UUID id,UUID organizationId,String kind,String name,OffsetDateTime createdAt,
        String displayName,String preview,OffsetDateTime lastActivity,long unreadCount,String visibility,
        String description,boolean archived,boolean joined,boolean canManage,long revision) {
        @Override public String toString(){return "Conversation[redacted]";}
    }
    public record Reaction(String emoji,long count,boolean mine) {}
    public record Message(UUID id,UUID conversationId,UUID senderId,String body,OffsetDateTime createdAt,
        String senderName,OffsetDateTime editedAt,OffsetDateTime deletedAt,int version,UUID replyTo,
        String replyBody,String replySenderName,List<Reaction> reactions,List<UUID> mentions) {
        @Override public String toString(){return "Message[redacted]";}
    }
    public record Person(UUID id,String fullName,String role) {
        @Override public String toString(){return "Person[redacted]";}
    }
    private record Access(String kind,String visibility,boolean archived,UUID creator) {}
    private ApiException error(HttpStatus s,String code){return new ApiException(s,code,"This messaging operation is unavailable. Refresh and check your access.");}
    private String member(UUID org,UUID actor,boolean write) {
        if(write && db.query("SELECT id FROM projectflow.organizations WHERE id=? FOR UPDATE",(r,n)->r.getObject(1),org).isEmpty())throw error(HttpStatus.NOT_FOUND,"CHAT_NOT_FOUND");
        return db.query("SELECT role FROM projectflow.organization_memberships WHERE organization_id=? AND user_id=?",(r,n)->r.getString(1),org,actor).stream().findFirst().orElseThrow(()->error(HttpStatus.NOT_FOUND,"ORGANIZATION_NOT_FOUND"));
    }
    private Access access(UUID org,UUID conversation,UUID actor,boolean write) {
        member(org,actor,write);
        var c=db.query("SELECT c.* FROM projectflow.chat_conversations c JOIN projectflow.chat_participants p ON p.organization_id=c.organization_id AND p.conversation_id=c.id WHERE c.organization_id=? AND c.id=? AND p.user_id=?",(r,n)->new Access(r.getString("kind"),r.getString("visibility"),r.getObject("archived_at")!=null,r.getObject("created_by",UUID.class)),org,conversation,actor).stream().findFirst().orElseThrow(()->error(HttpStatus.NOT_FOUND,"CHAT_NOT_FOUND"));
        if(write && c.archived())throw error(HttpStatus.CONFLICT,"CHANNEL_ARCHIVED");return c;
    }
    private void manager(UUID org,UUID actor,Access c) {
        if(c.kind().equals("DIRECT"))throw error(HttpStatus.BAD_REQUEST,"NOT_A_CHANNEL");
        String role=member(org,actor,false);
        if(!c.creator().equals(actor)&&!Set.of("OWNER","ADMIN").contains(role))throw error(HttpStatus.FORBIDDEN,"CHANNEL_MANAGER_REQUIRED");
    }
    private void touch(UUID org,UUID c) {db.update("UPDATE projectflow.chat_conversations SET revision=revision+1,updated_at=clock_timestamp() WHERE organization_id=? AND id=?",org,c);}
    private static String query(String q) {
        if(q==null)return "";if(q.length()>100||q.codePoints().anyMatch(Character::isISOControl))throw new ApiException(HttpStatus.BAD_REQUEST,"INVALID_INPUT","Invalid search.");
        return q.strip().replaceAll("[\\p{Z}\\s]+"," ").toLowerCase(Locale.ROOT);
    }
    public List<Conversation> list(UUID org,UUID actor){return list(org,actor,"",null,false);}
    public List<Conversation> list(UUID org,UUID actor,String q,UUID before,boolean browse) {
        return conversations(org,actor,q,before,browse,null);
    }
    private List<Conversation> conversations(UUID org,UUID actor,String q,UUID before,boolean browse,UUID target) {
        member(org,actor,false);q=query(q);
        if(before!=null && db.query("SELECT c.id FROM projectflow.chat_conversations c WHERE c.organization_id=? AND c.id=? AND (EXISTS(SELECT 1 FROM projectflow.chat_participants p WHERE p.conversation_id=c.id AND p.user_id=?) OR (? AND c.visibility='PUBLIC'))",(r,n)->r.getObject(1),org,before,actor,browse).isEmpty())throw error(HttpStatus.BAD_REQUEST,"INVALID_CURSOR");
        return db.query("""
          SELECT c.*,p.user_id IS NOT NULL AS joined,
            CASE WHEN c.kind='DIRECT' THEN coalesce(other.full_name,'Former member') ELSE c.name END AS display_name,
            left(coalesce(last.body,CASE WHEN last.deleted_at IS NOT NULL THEN 'Message deleted' ELSE '' END),160) AS preview,
            coalesce(last.created_at,c.created_at) AS last_activity,
            (SELECT count(*) FROM projectflow.chat_messages m WHERE m.conversation_id=c.id AND m.sender_id<>? AND m.deleted_at IS NULL AND m.message_seq>p.last_read_seq) AS unread,
            (c.created_by=? OR EXISTS(SELECT 1 FROM projectflow.organization_memberships a WHERE a.organization_id=c.organization_id AND a.user_id=? AND a.role IN ('OWNER','ADMIN'))) AS manage
          FROM projectflow.chat_conversations c
          LEFT JOIN projectflow.chat_participants p ON p.conversation_id=c.id AND p.organization_id=c.organization_id AND p.user_id=?
          LEFT JOIN LATERAL (SELECT u.full_name FROM projectflow.chat_participants x JOIN projectflow.app_users u ON u.id=x.user_id JOIN projectflow.organization_memberships om ON om.organization_id=x.organization_id AND om.user_id=x.user_id WHERE x.conversation_id=c.id AND x.user_id<>? ORDER BY x.user_id LIMIT 1) other ON c.kind='DIRECT'
          LEFT JOIN LATERAL (SELECT body,created_at,deleted_at FROM projectflow.chat_messages m WHERE m.conversation_id=c.id ORDER BY message_seq DESC LIMIT 1) last ON p.user_id IS NOT NULL
          WHERE c.organization_id=? AND (p.user_id IS NOT NULL OR (? AND c.visibility='PUBLIC' AND c.archived_at IS NULL))
            AND (NOT ? OR c.kind<>'DIRECT') AND (?::uuid IS NULL OR c.id=?)
            AND position(? in lower(regexp_replace(CASE WHEN c.kind='DIRECT' THEN coalesce(other.full_name,'Former member') ELSE c.name END,'[[:space:]]+',' ','g')))>0
            AND (?::uuid IS NULL OR (c.updated_at,c.id)<(SELECT updated_at,id FROM projectflow.chat_conversations WHERE id=? AND organization_id=?))
          ORDER BY c.updated_at DESC,c.id DESC LIMIT 100
          """,(r,n)->new Conversation(r.getObject("id",UUID.class),org,r.getString("kind"),r.getString("name"),r.getObject("created_at",OffsetDateTime.class),r.getString("display_name"),r.getString("preview"),r.getObject("last_activity",OffsetDateTime.class),r.getBoolean("joined")?r.getLong("unread"):0,r.getString("visibility"),r.getString("description"),r.getObject("archived_at")!=null,r.getBoolean("joined"),r.getBoolean("manage")&&r.getBoolean("joined")&&!r.getString("kind").equals("DIRECT"),r.getLong("revision")),actor,actor,actor,actor,actor,org,browse,browse,target,target,q,before,before,org);
    }
    private Conversation summary(UUID org,UUID c,UUID actor) {
        return conversations(org,actor,"",null,false,c).stream().filter(v->v.id().equals(c)).findFirst().orElseGet(()->{
            // Newly touched writes are always first; inaccessible/missing results fail closed.
            throw error(HttpStatus.NOT_FOUND,"CHAT_NOT_FOUND");
        });
    }
    @Transactional public Conversation createDirect(UUID org,UUID actor,UUID recipient) {
        member(org,actor,true);if(actor.equals(recipient))throw error(HttpStatus.BAD_REQUEST,"INVALID_RECIPIENT");member(org,recipient,false);
        var c=legacy.createDirect(org,actor,recipient);legacy.addParticipant(org,c.id(),actor);legacy.addParticipant(org,c.id(),recipient);touch(org,c.id());return summary(org,c.id(),actor);
    }
    @Transactional public Conversation channel(UUID org,UUID actor,String name,String description,String visibility,UUID project) {
        member(org,actor,true);name=name==null?"":name.strip();description=description==null?"":description.strip();
        if(name.isBlank()||name.length()>150||description.length()>1000||!Set.of("PUBLIC","PRIVATE").contains(visibility))throw error(HttpStatus.BAD_REQUEST,"INVALID_CHANNEL");
        if(project!=null && db.query("SELECT id FROM projectflow.projects WHERE organization_id=? AND id=?",(r,n)->r.getObject(1),org,project).isEmpty())throw error(HttpStatus.NOT_FOUND,"PROJECT_NOT_FOUND");
        UUID id=db.queryForObject("INSERT INTO projectflow.chat_conversations(organization_id,kind,name,description,visibility,project_id,created_by) VALUES (?,?,?,?,?,?,?) RETURNING id",UUID.class,org,project==null?"ORGANIZATION":"PROJECT",name,description,visibility,project,actor);
        legacy.addParticipant(org,id,actor);return summary(org,id,actor);
    }
    @Transactional public Conversation defaultChannel(UUID org,UUID actor) {
        member(org,actor,true);
        db.update("INSERT INTO projectflow.chat_conversations(organization_id,kind,name,visibility,is_default,created_by) VALUES (?,'ORGANIZATION','General','PUBLIC',true,?) ON CONFLICT(organization_id) WHERE is_default DO NOTHING",org,actor);
        UUID c=db.queryForObject("SELECT id FROM projectflow.chat_conversations WHERE organization_id=? AND is_default",UUID.class,org);accessPublic(org,c);legacy.addParticipant(org,c,actor);touch(org,c);return summary(org,c,actor);
    }
    private void accessPublic(UUID org,UUID c) {
        if(!Boolean.TRUE.equals(db.queryForObject("SELECT EXISTS(SELECT 1 FROM projectflow.chat_conversations WHERE organization_id=? AND id=? AND visibility='PUBLIC' AND archived_at IS NULL)",Boolean.class,org,c)))throw error(HttpStatus.NOT_FOUND,"CHAT_NOT_FOUND");
    }
    @Transactional public Conversation join(UUID org,UUID c,UUID actor) {member(org,actor,true);accessPublic(org,c);legacy.addParticipant(org,c,actor);touch(org,c);return summary(org,c,actor);}
    @Transactional public void leave(UUID org,UUID c,UUID actor) {
        member(org,actor,true);Access a=access(org,c,actor,false);if(a.kind().equals("DIRECT"))throw error(HttpStatus.BAD_REQUEST,"NOT_A_CHANNEL");
        if(a.creator().equals(actor)&&!remainingManager(org,c,actor))throw error(HttpStatus.CONFLICT,"CHANNEL_MANAGER_REQUIRED");
        db.update("DELETE FROM projectflow.chat_participants WHERE organization_id=? AND conversation_id=? AND user_id=?",org,c,actor);touch(org,c);
    }
    @Transactional public Conversation editChannel(UUID org,UUID c,UUID actor,String name,String description,boolean archive) {
        Access a=access(org,c,actor,true);manager(org,actor,a);
        if(name==null||name.isBlank()||name.length()>150||description==null||description.length()>1000)throw error(HttpStatus.BAD_REQUEST,"INVALID_CHANNEL");
        db.update("UPDATE projectflow.chat_conversations SET name=?,description=?,archived_at=CASE WHEN ? THEN clock_timestamp() ELSE archived_at END WHERE organization_id=? AND id=?",name.strip(),description.strip(),archive,org,c);touch(org,c);return summary(org,c,actor);
    }
    private boolean remainingManager(UUID org,UUID c,UUID excluding) {
        return Boolean.TRUE.equals(db.queryForObject("SELECT EXISTS(SELECT 1 FROM projectflow.chat_participants p JOIN projectflow.organization_memberships m ON m.organization_id=p.organization_id AND m.user_id=p.user_id WHERE p.organization_id=? AND p.conversation_id=? AND p.user_id<>? AND m.role IN ('OWNER','ADMIN'))",Boolean.class,org,c,excluding));
    }
    public List<Person> members(UUID org,UUID c,UUID actor,UUID after) {
        access(org,c,actor,false);
        return db.query("SELECT u.id,u.full_name,m.role FROM projectflow.chat_participants p JOIN projectflow.organization_memberships m ON m.organization_id=p.organization_id AND m.user_id=p.user_id JOIN projectflow.app_users u ON u.id=p.user_id WHERE p.organization_id=? AND p.conversation_id=? AND (?::uuid IS NULL OR u.id>?) ORDER BY u.id LIMIT 50",(r,n)->new Person(r.getObject(1,UUID.class),r.getString(2),r.getString(3)),org,c,after,after);
    }
    @Transactional public void membership(UUID org,UUID c,UUID actor,UUID person,boolean remove) {
        Access a=access(org,c,actor,true);manager(org,actor,a);member(org,person,false);
        if(remove) {
            if(a.creator().equals(person)&&!remainingManager(org,c,person))throw error(HttpStatus.CONFLICT,"CHANNEL_MANAGER_REQUIRED");
            db.update("DELETE FROM projectflow.chat_participants WHERE organization_id=? AND conversation_id=? AND user_id=?",org,c,person);
        } else {
            int added=db.update("INSERT INTO projectflow.chat_participants(organization_id,conversation_id,user_id) VALUES (?,?,?) ON CONFLICT DO NOTHING",org,c,person);
            if(added>0&&!person.equals(actor))notify(org,c,null,person,"CHANNEL_INVITE","invite:"+c+":"+person+":"+UUID.randomUUID());
        }
        touch(org,c);
    }
    public List<Message> messages(UUID org,UUID c,UUID actor) {return messages(org,c,actor,null,"");}
    public List<Message> messages(UUID org,UUID c,UUID actor,UUID before,String q) {
        access(org,c,actor,false);q=query(q);
        if(before!=null && !Boolean.TRUE.equals(db.queryForObject("SELECT EXISTS(SELECT 1 FROM projectflow.chat_messages WHERE id=? AND organization_id=? AND conversation_id=?)",Boolean.class,before,org,c)))throw error(HttpStatus.BAD_REQUEST,"INVALID_CURSOR");
        return db.query("""
          SELECT m.*,u.full_name,r.body AS reply_body,ru.full_name AS reply_name
          FROM projectflow.chat_messages m JOIN projectflow.app_users u ON u.id=m.sender_id
          LEFT JOIN projectflow.chat_messages r ON r.id=m.reply_to AND r.conversation_id=m.conversation_id
          LEFT JOIN projectflow.app_users ru ON ru.id=r.sender_id
          WHERE m.organization_id=? AND m.conversation_id=?
           AND (?='' OR (m.deleted_at IS NULL AND position(? in lower(m.body))>0))
           AND (?::uuid IS NULL OR m.message_seq<(SELECT message_seq FROM projectflow.chat_messages WHERE id=? AND conversation_id=?))
          ORDER BY m.message_seq DESC LIMIT 50
          """,(r,n)->new Message(r.getObject("id",UUID.class),c,r.getObject("sender_id",UUID.class),r.getString("body"),r.getObject("created_at",OffsetDateTime.class),r.getString("full_name"),r.getObject("edited_at",OffsetDateTime.class),r.getObject("deleted_at",OffsetDateTime.class),r.getInt("version"),r.getObject("reply_to",UUID.class),r.getString("reply_body"),r.getString("reply_name"),reactions(r.getObject("id",UUID.class),actor),mentionIds(r.getObject("id",UUID.class))),org,c,q,q,before,before,c);
    }
    private List<UUID> mentionIds(UUID message) {return db.query("SELECT user_id FROM projectflow.chat_mentions WHERE message_id=? ORDER BY user_id",(r,n)->r.getObject(1,UUID.class),message);}
    private List<Reaction> reactions(UUID m,UUID actor) {return db.query("SELECT emoji,count(*),bool_or(user_id=?) FROM projectflow.chat_reactions WHERE message_id=? GROUP BY emoji ORDER BY emoji",(r,n)->new Reaction(r.getString(1),r.getLong(2),r.getBoolean(3)),actor,m);}
    private Message message(UUID org,UUID c,UUID actor,UUID id) {
        // Lookup uses the same scoped mapper without limiting older message mutations.
        var at=db.query("SELECT created_at FROM projectflow.chat_messages WHERE organization_id=? AND conversation_id=? AND id=?",(r,n)->r.getObject(1,OffsetDateTime.class),org,c,id);
        if(at.isEmpty())throw error(HttpStatus.NOT_FOUND,"MESSAGE_NOT_FOUND");
        return db.query("SELECT m.*,u.full_name,r.body AS reply_body,ru.full_name AS reply_name FROM projectflow.chat_messages m JOIN projectflow.app_users u ON u.id=m.sender_id LEFT JOIN projectflow.chat_messages r ON r.id=m.reply_to AND r.conversation_id=m.conversation_id LEFT JOIN projectflow.app_users ru ON ru.id=r.sender_id WHERE m.organization_id=? AND m.conversation_id=? AND m.id=?",
          (r,n)->new Message(id,c,r.getObject("sender_id",UUID.class),r.getString("body"),r.getObject("created_at",OffsetDateTime.class),r.getString("full_name"),r.getObject("edited_at",OffsetDateTime.class),r.getObject("deleted_at",OffsetDateTime.class),r.getInt("version"),r.getObject("reply_to",UUID.class),r.getString("reply_body"),r.getString("reply_name"),reactions(id,actor),mentionIds(id)),org,c,id).getFirst();
    }
    private String text(String body) {if(body==null||body.isBlank()||body.length()>4000)throw error(HttpStatus.BAD_REQUEST,"INVALID_MESSAGE");return body.strip();}
    private String hash(String body,UUID reply,List<UUID> mentions) {
        try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest((body+"\n"+reply+"\n"+mentions).getBytes(StandardCharsets.UTF_8)));}catch(Exception e){throw new IllegalStateException("Digest unavailable");}
    }
    @Transactional public Message send(UUID org,UUID c,UUID actor,String body) {return send(org,c,actor,body,null,null,List.of());}
    @Transactional public Message send(UUID org,UUID c,UUID actor,String body,UUID request,UUID reply,List<UUID> mentionInput) {
        Access a=access(org,c,actor,true);body=text(body);if(mentionInput!=null&&mentionInput.stream().anyMatch(Objects::isNull))throw error(HttpStatus.BAD_REQUEST,"INVALID_MENTIONS");var mentions=new ArrayList<>(new TreeSet<>(mentionInput==null?List.of():mentionInput));
        if(mentions.size()>20)throw error(HttpStatus.BAD_REQUEST,"INVALID_MENTIONS");
        for(UUID person:mentions)if(!legacy.isMember(org,person)||!legacy.isParticipant(org,c,person))throw error(HttpStatus.BAD_REQUEST,"INVALID_MENTIONS");
        Message parent=reply==null?null:message(org,c,actor,reply);
        String digest=hash(body,reply,mentions);
        if(request!=null) {
            var existing=db.query("SELECT id,request_hash FROM projectflow.chat_messages WHERE conversation_id=? AND sender_id=? AND request_id=?",(r,n)->Map.entry(r.getObject(1,UUID.class),r.getString(2)),c,actor,request);
            if(!existing.isEmpty()) {if(!existing.getFirst().getValue().equals(digest))throw error(HttpStatus.CONFLICT,"MESSAGE_REQUEST_CONFLICT");return message(org,c,actor,existing.getFirst().getKey());}
        }
        Long sequence=db.queryForObject("UPDATE projectflow.chat_conversations SET next_message_seq=next_message_seq+1 WHERE organization_id=? AND id=? RETURNING next_message_seq",Long.class,org,c);
        UUID id=db.queryForObject("INSERT INTO projectflow.chat_messages(organization_id,conversation_id,sender_id,body,request_id,request_hash,reply_to,message_seq) VALUES (?,?,?,?,?,?,?,?) RETURNING id",UUID.class,org,c,actor,body,request,request==null?null:digest,reply,sequence);
        for(UUID person:mentions)db.update("INSERT INTO projectflow.chat_mentions(conversation_id,message_id,user_id) VALUES (?,?,?)",c,id,person);
        var recipients=new LinkedHashMap<UUID,String>();
        if(a.kind().equals("DIRECT"))for(UUID person:db.query("SELECT user_id FROM projectflow.chat_participants WHERE organization_id=? AND conversation_id=?",(r,n)->r.getObject(1,UUID.class),org,c))recipients.put(person,"CHAT_MESSAGE");
        if(parent!=null&&legacy.isParticipant(org,c,parent.senderId()))recipients.put(parent.senderId(),"CHAT_REPLY");
        for(UUID person:mentions)recipients.put(person,"CHAT_MENTION");
        recipients.remove(actor);
        recipients.forEach((person,kind)->notify(org,c,id,person,kind,"message:"+id));touch(org,c);return message(org,c,actor,id);
    }
    private void notify(UUID org,UUID c,UUID m,UUID recipient,String kind,String key) {db.update("INSERT INTO projectflow.notifications(organization_id,recipient_id,kind,conversation_id,message_id,dedupe_key) VALUES (?,?,?,?,?,?) ON CONFLICT(organization_id,recipient_id,dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING",org,recipient,kind,c,m,key);}
    @Transactional public Message edit(UUID org,UUID c,UUID actor,UUID id,String body,int version,boolean delete) {
        access(org,c,actor,true);Message old=message(org,c,actor,id);
        if(!old.senderId().equals(actor))throw error(HttpStatus.FORBIDDEN,"MESSAGE_AUTHOR_REQUIRED");
        if(old.version()!=version)throw error(HttpStatus.CONFLICT,"MESSAGE_VERSION_CONFLICT");
        if(old.deletedAt()!=null)throw error(HttpStatus.GONE,"MESSAGE_DELETED");
        db.update("UPDATE projectflow.chat_messages SET body=?,edited_at=CASE WHEN ? THEN edited_at ELSE clock_timestamp() END,deleted_at=CASE WHEN ? THEN clock_timestamp() ELSE NULL END,updated_at=clock_timestamp(),version=version+1 WHERE organization_id=? AND conversation_id=? AND id=?",delete?null:text(body),delete,delete,org,c,id);
        if(delete){db.update("DELETE FROM projectflow.chat_reactions WHERE message_id=?",id);db.update("DELETE FROM projectflow.chat_mentions WHERE message_id=?",id);}
        touch(org,c);return message(org,c,actor,id);
    }
    @Transactional public Message reaction(UUID org,UUID c,UUID actor,UUID id,String emoji,boolean remove) {
        access(org,c,actor,true);Message old=message(org,c,actor,id);if(old.deletedAt()!=null)throw error(HttpStatus.GONE,"MESSAGE_DELETED");
        if(!Set.of("👍","❤️","😂","🎉","👀","✅").contains(emoji))throw error(HttpStatus.BAD_REQUEST,"INVALID_REACTION");
        if(remove)db.update("DELETE FROM projectflow.chat_reactions WHERE message_id=? AND user_id=? AND emoji=?",id,actor,emoji);
        else db.update("INSERT INTO projectflow.chat_reactions(conversation_id,message_id,user_id,emoji) VALUES (?,?,?,?) ON CONFLICT DO NOTHING",c,id,actor,emoji);
        touch(org,c);return message(org,c,actor,id);
    }
    @Transactional public void read(UUID org,UUID c,UUID actor,UUID through) {
        member(org,actor,true);access(org,c,actor,false);
        if(through==null)return;
        var rows=db.query("SELECT created_at FROM projectflow.chat_messages WHERE organization_id=? AND conversation_id=? AND id=?",(r,n)->r.getObject(1,OffsetDateTime.class),org,c,through);
        if(rows.isEmpty())throw error(HttpStatus.BAD_REQUEST,"INVALID_READ_POSITION");
        db.update("UPDATE projectflow.chat_participants SET last_read_at=greatest(coalesce(last_read_at,'-infinity'::timestamptz),?),last_read_seq=greatest(last_read_seq,(SELECT message_seq FROM projectflow.chat_messages WHERE id=? AND conversation_id=?)) WHERE organization_id=? AND conversation_id=? AND user_id=?",rows.getFirst(),through,c,org,c,actor);
    }
    public String revision(UUID org,UUID actor) {
        member(org,actor,false);
        return db.queryForObject("SELECT coalesce(string_agg(c.id::text||':'||c.revision||':'||coalesce(p.last_read_seq::text,'0'),',' ORDER BY c.id),'') FROM projectflow.chat_conversations c LEFT JOIN projectflow.chat_participants p ON p.conversation_id=c.id AND p.organization_id=c.organization_id AND p.user_id=? WHERE c.organization_id=? AND (p.user_id IS NOT NULL OR c.visibility='PUBLIC')",String.class,actor,org);
    }
    public void authorizeTyping(UUID org,UUID c,UUID actor){Access a=access(org,c,actor,false);if(a.archived())throw error(HttpStatus.CONFLICT,"CHANNEL_ARCHIVED");}
    public Conversation conversation(UUID org,UUID c,UUID actor){access(org,c,actor,false);return summary(org,c,actor);}
    public Message findMessage(UUID org,UUID c,UUID actor,UUID id){access(org,c,actor,false);return message(org,c,actor,id);}
}
