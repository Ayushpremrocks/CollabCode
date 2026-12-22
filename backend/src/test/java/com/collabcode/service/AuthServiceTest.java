package com.collabcode.service;

import com.collabcode.dto.AuthRequest;
import com.collabcode.dto.AuthResponse;
import com.collabcode.dto.RegisterRequest;
import com.collabcode.model.User;
import com.collabcode.repository.UserRepository;
import com.collabcode.security.JwtService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.server.ResponseStatusException;

import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class AuthServiceTest {

    private UserRepository userRepository;
    private PasswordEncoder passwordEncoder;
    private JwtService jwtService;
    private AuthService authService;

    @BeforeEach
    void setUp() {
        userRepository = mock(UserRepository.class);
        passwordEncoder = new BCryptPasswordEncoder();
        jwtService = new JwtService("unit-test-secret-key-at-least-32-chars", 3600);
        authService = new AuthService(userRepository, passwordEncoder, jwtService);
    }

    @Test
    void registerHashesPasswordAndReturnsVerifiableJwt() {
        when(userRepository.existsByEmail("alice@example.com")).thenReturn(false);
        when(userRepository.existsByUsername("alice")).thenReturn(false);
        when(userRepository.save(any(User.class))).thenAnswer(inv -> {
            User u = inv.getArgument(0);
            u.setId(42L);
            return u;
        });

        AuthResponse res = authService.register(new RegisterRequest("alice", "Alice@Example.com", "secret1234"));
        assertThat(res.getUser().getId()).isEqualTo(42L);
        assertThat(res.getUser().getUsername()).isEqualTo("alice");
        assertThat(res.getUser().getEmail()).isEqualTo("alice@example.com");

        Jwt decoded = jwtService.decode(res.getToken());
        assertThat(JwtService.extractUserId(decoded)).isEqualTo(42L);
        assertThat(decoded.getClaimAsString("username")).isEqualTo("alice");
    }

    @Test
    void registerRejectsDuplicateEmailOrUsername() {
        when(userRepository.existsByEmail("taken@example.com")).thenReturn(true);
        assertThatThrownBy(() -> authService.register(new RegisterRequest("newuser", "taken@example.com", "secret1234")))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("409");

        when(userRepository.existsByEmail("free@example.com")).thenReturn(false);
        when(userRepository.existsByUsername("taken")).thenReturn(true);
        assertThatThrownBy(() -> authService.register(new RegisterRequest("taken", "free@example.com", "secret1234")))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("409");
    }

    @Test
    void loginVerifiesPasswordAndRejectsWrongPassword() {
        User alice = User.builder()
                .id(7L)
                .username("alice")
                .email("alice@example.com")
                .passwordHash(passwordEncoder.encode("secret1234"))
                .build();
        when(userRepository.findByEmail("alice@example.com")).thenReturn(Optional.of(alice));

        AuthResponse ok = authService.login(new AuthRequest("ALICE@example.com", "secret1234"));
        assertThat(ok.getToken()).isNotBlank();
        assertThat(ok.getUser().getId()).isEqualTo(7L);

        assertThatThrownBy(() -> authService.login(new AuthRequest("alice@example.com", "wrong")))
                .isInstanceOf(ResponseStatusException.class)
                .hasMessageContaining("401");
    }
}
