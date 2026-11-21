package com.projectflow.backend.chat;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import java.util.*;

@RestController
@RequestMapping("/api/v1/organizations/{organizationId}/chats")
public class ChatController {
    private final ChatService chats;
    private final ChatEvents events;
    public ChatController(ChatService chats,ChatEvents events){this.chats=chats;this.events=events;}
    private UUID user(Jwt jwt){return UUID.fromString(jwt.getSubject());}
    public record DirectRequest(@NotNull UUID recipientId) {}
    public record MessageRequest(@NotBlank @Size(max=4000) String body,UUID requestId,UUID replyTo,@Size(max=20) List<@NotNull UUID> mentions) {
        @Override public String toString(){return "MessageRequest[redacted]";}
    }
    public record ChannelRequest(@NotBlank @Size(max=150) String name,@Size(max=1000) String description,@NotNull String visibility,UUID projectId) {}
    public record ChannelEdit(@NotBlank @Size(max=150) String name,@NotNull @Size(max=1000) String description,boolean archive) {}
    public record PersonRequest(@NotNull UUID userId) {}
    public record Edit(@NotBlank @Size(max=4000) String body,@Min(1) int version) { @Override public String toString(){return "Edit[redacted]";} }
    public record Reaction(@NotNull String emoji,boolean remove) {}
    public record Read(UUID through) {}
    @GetMapping("/capabilities") public Map<String,Integer> capabilities(@PathVariable UUID organizationId,@AuthenticationPrincipal Jwt jwt){chats.revision(organizationId,user(jwt));return Map.of("version",2);}
    @GetMapping public List<ChatService.Conversation> list(@PathVariable UUID organizationId,@AuthenticationPrincipal Jwt jwt,@RequestParam(defaultValue="") String q,@RequestParam(required=false) UUID before,@RequestParam(defaultValue="false") boolean browse){return chats.list(organizationId,user(jwt),q,before,browse);}
    @PostMapping("/direct") public ResponseEntity<ChatService.Conversation> direct(@PathVariable UUID organizationId,@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody DirectRequest r){return ResponseEntity.status(201).body(chats.createDirect(organizationId,user(jwt),r.recipientId()));}
    @PostMapping("/channels") public ResponseEntity<ChatService.Conversation> channel(@PathVariable UUID organizationId,@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody ChannelRequest r){return ResponseEntity.status(201).body(chats.channel(organizationId,user(jwt),r.name(),r.description(),r.visibility(),r.projectId()));}
    @PostMapping("/default") public ChatService.Conversation general(@PathVariable UUID organizationId,@AuthenticationPrincipal Jwt jwt){return chats.defaultChannel(organizationId,user(jwt));}
    @GetMapping("/{conversationId}") public ChatService.Conversation conversation(@PathVariable UUID organizationId,@PathVariable UUID conversationId,@AuthenticationPrincipal Jwt jwt){return chats.conversation(organizationId,conversationId,user(jwt));}
    @PatchMapping("/{conversationId}") public ChatService.Conversation editChannel(@PathVariable UUID organizationId,@PathVariable UUID conversationId,@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody ChannelEdit r){return chats.editChannel(organizationId,conversationId,user(jwt),r.name(),r.description(),r.archive());}
    @PostMapping("/{conversationId}/join") public ChatService.Conversation join(@PathVariable UUID organizationId,@PathVariable UUID conversationId,@AuthenticationPrincipal Jwt jwt){return chats.join(organizationId,conversationId,user(jwt));}
    @PostMapping("/{conversationId}/leave") public ResponseEntity<Void> leave(@PathVariable UUID organizationId,@PathVariable UUID conversationId,@AuthenticationPrincipal Jwt jwt){chats.leave(organizationId,conversationId,user(jwt));return ResponseEntity.noContent().build();}
    @GetMapping("/{conversationId}/members") public List<ChatService.Person> members(@PathVariable UUID organizationId,@PathVariable UUID conversationId,@AuthenticationPrincipal Jwt jwt,@RequestParam(required=false) UUID after){return chats.members(organizationId,conversationId,user(jwt),after);}
    @PostMapping("/{conversationId}/members") public ResponseEntity<Void> add(@PathVariable UUID organizationId,@PathVariable UUID conversationId,@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody PersonRequest r){chats.membership(organizationId,conversationId,user(jwt),r.userId(),false);return ResponseEntity.noContent().build();}
    @DeleteMapping("/{conversationId}/members/{personId}") public ResponseEntity<Void> remove(@PathVariable UUID organizationId,@PathVariable UUID conversationId,@PathVariable UUID personId,@AuthenticationPrincipal Jwt jwt){chats.membership(organizationId,conversationId,user(jwt),personId,true);return ResponseEntity.noContent().build();}
    @GetMapping("/{conversationId}/messages") public List<ChatService.Message> messages(@PathVariable UUID organizationId,@PathVariable UUID conversationId,@AuthenticationPrincipal Jwt jwt,@RequestParam(required=false) UUID before,@RequestParam(defaultValue="") String q){return chats.messages(organizationId,conversationId,user(jwt),before,q);}
    @PostMapping("/{conversationId}/messages") public ResponseEntity<ChatService.Message> send(@PathVariable UUID organizationId,@PathVariable UUID conversationId,@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody MessageRequest r){return ResponseEntity.status(201).body(chats.send(organizationId,conversationId,user(jwt),r.body(),r.requestId(),r.replyTo(),r.mentions()));}
    @GetMapping("/{conversationId}/messages/{messageId}") public ChatService.Message message(@PathVariable UUID organizationId,@PathVariable UUID conversationId,@PathVariable UUID messageId,@AuthenticationPrincipal Jwt jwt){return chats.findMessage(organizationId,conversationId,user(jwt),messageId);}
    @PatchMapping("/{conversationId}/messages/{messageId}") public ChatService.Message edit(@PathVariable UUID organizationId,@PathVariable UUID conversationId,@PathVariable UUID messageId,@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody Edit r){return chats.edit(organizationId,conversationId,user(jwt),messageId,r.body(),r.version(),false);}
    @DeleteMapping("/{conversationId}/messages/{messageId}") public ChatService.Message delete(@PathVariable UUID organizationId,@PathVariable UUID conversationId,@PathVariable UUID messageId,@AuthenticationPrincipal Jwt jwt,@RequestParam int version){return chats.edit(organizationId,conversationId,user(jwt),messageId,null,version,true);}
    @PostMapping("/{conversationId}/messages/{messageId}/reactions") public ChatService.Message reaction(@PathVariable UUID organizationId,@PathVariable UUID conversationId,@PathVariable UUID messageId,@AuthenticationPrincipal Jwt jwt,@Valid @RequestBody Reaction r){return chats.reaction(organizationId,conversationId,user(jwt),messageId,r.emoji(),r.remove());}
    @PostMapping("/{conversationId}/read") public ResponseEntity<Void> read(@PathVariable UUID organizationId,@PathVariable UUID conversationId,@AuthenticationPrincipal Jwt jwt,@RequestBody Read r){chats.read(organizationId,conversationId,user(jwt),r.through());return ResponseEntity.noContent().build();}
    @PostMapping("/{conversationId}/typing") public ResponseEntity<Void> typing(@PathVariable UUID organizationId,@PathVariable UUID conversationId,@AuthenticationPrincipal Jwt jwt){events.typing(organizationId,conversationId,user(jwt));return ResponseEntity.noContent().build();}
    @GetMapping(value="/events",produces="text/event-stream") public SseEmitter events(@PathVariable UUID organizationId,@AuthenticationPrincipal Jwt jwt){return events.subscribe(organizationId,user(jwt),jwt.getExpiresAt());}
}
