package com.collabcode.service;

import com.collabcode.dto.ExecuteCodeRequest;
import com.collabcode.dto.ExecuteCodeResponse;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;

class OnlineCompilerExecutorTest {

    private final ObjectMapper mapper = new ObjectMapper();

    private ExecuteCodeResponse map(String json, String language) throws Exception {
        return OnlineCompilerExecutor.map(mapper.readValue(json, OnlineCompilerExecutor.RunResult.class), language);
    }

    @Test
    void mapsAllFourteenSupportedLanguages() {
        OnlineCompilerExecutor executor = new OnlineCompilerExecutor("key", "https://api.onlinecompiler.io");
        assertThat(OnlineCompilerExecutor.LANGUAGE_TO_COMPILER).containsOnlyKeys(
                CodeExecutionService.EXECUTABLE_LANGUAGES.toArray(String[]::new));
        for (String lang : CodeExecutionService.EXECUTABLE_LANGUAGES) {
            assertThat(executor.supportsLanguage(lang)).isTrue();
        }
        assertThat(executor.supportsLanguage("kotlin")).isFalse();
    }

    @Test
    void sendsOfficialRequestFormatWithAuthorizationHeaderAndInputField() throws IOException {
        AtomicReference<String> authHeader = new AtomicReference<>();
        AtomicReference<String> requestBody = new AtomicReference<>();
        AtomicReference<String> requestPath = new AtomicReference<>();

        HttpServer server = HttpServer.create(new InetSocketAddress(0), 0);
        server.createContext("/", exchange -> {
            requestPath.set(exchange.getRequestURI().getPath());
            authHeader.set(exchange.getRequestHeaders().getFirst("Authorization"));
            requestBody.set(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] resp = """
                    {"output":"Hello, World!\\n","error":"","status":"success","exit_code":0,"signal":null,"time":"0.0248","memory":"8192"}
                    """.getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, resp.length);
            exchange.getResponseBody().write(resp);
            exchange.close();
        });
        server.start();
        try {
            int port = server.getAddress().getPort();
            OnlineCompilerExecutor executor = new OnlineCompilerExecutor("test-api-key", "http://localhost:" + port);
            ExecuteCodeResponse res = executor.execute(ExecuteCodeRequest.builder()
                    .language("python")
                    .code("print('Hello, ' + input())")
                    .stdin("World!")
                    .build());

            assertThat(requestPath.get()).isEqualTo("/api/run-code-sync/");
            assertThat(authHeader.get()).isEqualTo("test-api-key");

            JsonNode sent = mapper.readTree(requestBody.get());
            assertThat(sent.get("compiler").asText()).isEqualTo("python-3.14");
            assertThat(sent.get("code").asText()).isEqualTo("print('Hello, ' + input())");
            assertThat(sent.get("input").asText()).isEqualTo("World!");
            assertThat(sent.has("stdin")).isFalse();

            assertThat(res.getStatus()).isEqualTo("Accepted");
            assertThat(res.getStatusId()).isEqualTo(CodeExecutionService.STATUS_ACCEPTED);
            assertThat(res.getStdout()).isEqualTo("Hello, World!\n");
            assertThat(res.getTime()).isEqualTo("0.0248");
            assertThat(res.getMemory()).isEqualTo(8192L);
        } finally {
            server.stop(0);
        }
    }

    @Test
    void handles429WithClearMessageAndRetryAfter() throws IOException {
        HttpServer server = HttpServer.create(new InetSocketAddress(0), 0);
        server.createContext("/", exchange -> {
            byte[] resp = "{\"error\":\"Too many runs in progress\"}".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Retry-After", "12");
            exchange.sendResponseHeaders(429, resp.length);
            exchange.getResponseBody().write(resp);
            exchange.close();
        });
        server.start();
        try {
            int port = server.getAddress().getPort();
            OnlineCompilerExecutor executor = new OnlineCompilerExecutor("test-api-key", "http://localhost:" + port);
            ExecuteCodeResponse res = executor.execute(ExecuteCodeRequest.builder()
                    .language("python").code("print(1)").build());

            assertThat(res.getStatusId()).isEqualTo(CodeExecutionService.STATUS_NOT_RUN);
            assertThat(res.getStatus()).isEqualTo("Rate Limited");
            assertThat(res.getStderr()).contains("rate limit").contains("12 seconds");
        } finally {
            server.stop(0);
        }
    }

    @Test
    void handles404InvalidKeyAndMissingKeyAndEmptyCode() throws IOException {
        OnlineCompilerExecutor unconfigured = new OnlineCompilerExecutor("", "https://api.onlinecompiler.io");
        ExecuteCodeResponse missing = unconfigured.execute(ExecuteCodeRequest.builder()
                .language("python").code("print(1)").build());
        assertThat(missing.getStatusId()).isEqualTo(CodeExecutionService.STATUS_NOT_RUN);
        assertThat(missing.getStderr()).contains("ONLINECOMPILER_API_KEY");

        ExecuteCodeResponse empty = new OnlineCompilerExecutor("k", "https://api.onlinecompiler.io")
                .execute(ExecuteCodeRequest.builder().language("python").code("").build());
        assertThat(empty.getStatusId()).isEqualTo(CodeExecutionService.STATUS_NOT_RUN);
        assertThat(empty.getStatus()).isEqualTo("Validation Error");

        HttpServer server = HttpServer.create(new InetSocketAddress(0), 0);
        server.createContext("/", exchange -> {
            byte[] resp = "{\"error\":\"Invalid API key\"}".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(404, resp.length);
            exchange.getResponseBody().write(resp);
            exchange.close();
        });
        server.start();
        try {
            OnlineCompilerExecutor executor = new OnlineCompilerExecutor("bad-key", "http://localhost:" + server.getAddress().getPort());
            ExecuteCodeResponse res = executor.execute(ExecuteCodeRequest.builder()
                    .language("python").code("print(1)").build());
            assertThat(res.getStatusId()).isEqualTo(CodeExecutionService.STATUS_NOT_RUN);
            assertThat(res.getStatus()).isEqualTo("Configuration Error");
        } finally {
            server.stop(0);
        }
    }

    @Test
    void mapsCompileErrorRuntimeErrorTimeoutAndSandboxErrors() throws Exception {
        ExecuteCodeResponse compileErr = map("""
                {"output":"","error":"Main.java:1: error: ';' expected\\n","status":"error","exit_code":1,"signal":null}
                """, "java");
        assertThat(compileErr.getStatus()).isEqualTo("Compilation Error");
        assertThat(compileErr.getStatusId()).isEqualTo(CodeExecutionService.STATUS_COMPILATION_ERROR);
        assertThat(compileErr.getCompileOutput()).contains("';' expected");

        ExecuteCodeResponse runtimeErr = map("""
                {"output":"step 1\\n","error":"Traceback...\\nZeroDivisionError\\n","status":"error","exit_code":1,"signal":null}
                """, "python");
        assertThat(runtimeErr.getStatus()).isEqualTo("Runtime Error");
        assertThat(runtimeErr.getStatusId()).isEqualTo(CodeExecutionService.STATUS_RUNTIME_ERROR);
        assertThat(runtimeErr.getStdout()).isEqualTo("step 1\n");
        assertThat(runtimeErr.getStderr()).contains("ZeroDivisionError");

        ExecuteCodeResponse tle = map("""
                {"output":"","error":"","status":"error","exit_code":124,"signal":null}
                """, "cpp");
        assertThat(tle.getStatus()).isEqualTo("Time Limit Exceeded");
        assertThat(tle.getStatusId()).isEqualTo(CodeExecutionService.STATUS_TIME_LIMIT);

        ExecuteCodeResponse oom = map("""
                {"output":"","error":"","status":"error","exit_code":137,"signal":9}
                """, "python");
        assertThat(oom.getStatus()).isEqualTo("Runtime Error");
        assertThat(oom.getStatusId()).isEqualTo(CodeExecutionService.STATUS_RUNTIME_ERROR);
        assertThat(oom.getStderr()).contains("memory");

        ExecuteCodeResponse sandboxFail = map("""
                {"output":"","error":"","status":"error","exit_code":-1,"signal":null}
                """, "python");
        assertThat(sandboxFail.getStatusId()).isEqualTo(CodeExecutionService.STATUS_NOT_RUN);
        assertThat(sandboxFail.getStatus()).isEqualTo("Internal Error");
    }
}
