package com.projectflow.backend.user;

import java.util.UUID;
import com.projectflow.backend.api.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class UserService {
    private final UserRepository users;
    public UserService(UserRepository users) { this.users = users; }
    @Transactional
    public UserProfile provision(UUID id, String name) {
        users.provision(id, name.strip());
        return profile(id);
    }
    @Transactional(readOnly = true)
    public UserProfile profile(UUID id) {
        return users.find(id).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND,
                "PROFILE_NOT_FOUND", "Application profile has not been provisioned."));
    }
}
