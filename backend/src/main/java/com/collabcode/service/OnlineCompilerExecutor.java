package com.collabcode.service;

import com.collabcode.dto.ExecuteCodeRequest;
import com.collabcode.dto.ExecuteCodeResponse;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Map;
import java.util.Set;

/**
 * Executes code via OnlineCompiler.io's synchronous REST API.
 *
 * Official endpoint (verified from https://api.onlinecompiler.io/openapi.json):
 *   POST {baseUrl}/api/run-code-sync/
 *   Header: Authorization: <ONLINECOMPILER_API_KEY>
 *   Body:   { "compiler": "<id>", "code": "<src>", "input": "<stdin>" }
 *
 * Response fields: output, error, status ("success"|"error"), exit_code, signal, time, memory.
 * Compiler IDs verified against GET https://api.onlinecompiler.io/api/compilers/.
 */
@Service
@ConditionalOnProperty(name = "app.execution.provider", havingValue = "onlinecompiler", matchIfMissing = true)
public class OnlineCompilerExecutor implements CodeExecutor {

    private static final Logger log = LoggerFactory.getLogger(OnlineCompilerExecutor.class);

    static final String RUN_CODE_PATH = "/api/run-code-sync/";
    private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(10);
    private static final Duration REQUEST_TIMEOUT = Duration.ofSeconds(45);

    /** Exact OnlineCompiler.io compiler IDs verified against GET /api/compilers/. */
    static final Map<String, String> LANGUAGE_TO_COMPILER = Map.ofEntries(
            Map.entry("javascript", "nodejs-24"),
            Map.entry("typescript", "typescript-deno"),
            Map.entry("python", "python-3.14"),
            Map.entry("java", "openjdk-25"),
            Map.entry("cpp", "g++-15"),
            Map.entry("c", "gcc-15"),
            Map.entry("csharp", "dotnet-csharp-10"),
            Map.entry("go", "go-1.26"),
            Map.entry("rust", "rust-1.93"),
            Map.entry("swift", "swift-6.4"),
            Map.entry("ruby", "ruby-4.0"),
            Map.entry("php", "php-8.5"),
            Map.entry("sql", "sqlite-3"),
            Map.entry("bash", "bash-5.2")
    );

    private static final Set<String> COMPILED_LANGUAGES = Set.of(
            "java", "cpp", "c", "csharp", "go", "rust", "swift", "typescript"
    );

    private final String apiKey;
    private final String runUrl;
    private final ObjectMapper objectMapper = new ObjectMapper();
    private volatile HttpClient httpClient;

    public OnlineCompilerExecutor(
            @Value("${app.onlinecompiler.api-key:}") String apiKey,
            @Value("${app.onlinecompiler.base-url:https://api.onlinecompiler.io}") String baseUrl) {
        this.apiKey = apiKey != null ? apiKey.trim() : "";
        String normalizedBase = (baseUrl == null || baseUrl.isBlank())
                ? "https://api.onlinecompiler.io"
                : baseUrl.trim().replaceAll("/+$", "");
        this.runUrl = normalizedBase + RUN_CODE_PATH;
    }

    @Override
    public boolean supportsLanguage(String language) {
        return language != null && LANGUAGE_TO_COMPILER.containsKey(language);
    }

    private HttpClient client() {
        if (httpClient == null) {
            synchronized (this) {
                if (httpClient == null) {
                    httpClient = HttpClient.newBuilder().connectTimeout(CONNECT_TIMEOUT).build();
                }
            }
        }
        return httpClient;
    }

    @Override
    public ExecuteCodeResponse execute(ExecuteCodeRequest request) {
        String language = request.getLanguage();
        String compilerId = LANGUAGE_TO_COMPILER.get(language);
        if (compilerId == null) {
            return error("Not Supported", "Running " + language + " code is not supported.");
        }
        if (apiKey.isEmpty()) {
            log.error("ONLINECOMPILER_API_KEY is not configured");
            return error("Configuration Error",
                    "Code execution is not configured on the server (missing ONLINECOMPILER_API_KEY).");
        }
        String code = request.getCode() != null ? request.getCode() : "";
        if (code.isEmpty()) {
            return error("Validation Error", "Code must not be empty.");
        }

        try {
            String body = objectMapper.writeValueAsString(Map.of(
                    "compiler", compilerId,
                    "code", code,
                    "input", request.getStdin() != null ? request.getStdin() : ""
            ));

            HttpRequest apiRequest = HttpRequest.newBuilder()
                    .uri(URI.create(runUrl))
                    .timeout(REQUEST_TIMEOUT)
                    .header("Content-Type", "application/json")
                    .header("Authorization", apiKey)
                    .POST(HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8))
                    .build();

            HttpResponse<String> response = client().send(apiRequest, HttpResponse.BodyHandlers.ofString());
            int statusCode = response.statusCode();
            if (statusCode == 429) {
                String retryAfter = response.headers().firstValue("Retry-After").orElse(null);
                log.warn("OnlineCompiler returned HTTP 429 (Retry-After={}): {}", retryAfter, snippet(response.body()));
                String msg = (retryAfter != null && !retryAfter.isBlank())
                        ? "Execution rate limit reached. Please wait " + retryAfter.trim() + " seconds and try again."
                        : "Execution rate limit reached. Please wait a moment and try again.";
                return error("Rate Limited", msg);
            }
            if (statusCode == 404) {
                log.error("OnlineCompiler returned HTTP 404 (invalid API key or endpoint): {}", snippet(response.body()));
                return error("Configuration Error",
                        "Code execution API key was rejected by the execution server.");
            }
            if (statusCode >= 400) {
                log.warn("OnlineCompiler returned HTTP {}: {}", statusCode, snippet(response.body()));
                return error("API Error",
                        "The execution server returned HTTP " + statusCode + ". Try again shortly.");
            }

            RunResult result = objectMapper.readValue(response.body(), RunResult.class);
            return map(result, language);

        } catch (HttpTimeoutException e) {
            return error("Timeout", "The execution server did not respond in time. Try again shortly.");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return error("Internal Error", "Execution was interrupted.");
        } catch (Exception e) {
            log.error("OnlineCompiler execution failed: {}", e.toString());
            return error("Internal Error", "Could not reach the execution server.");
        }
    }

    /**
     * Maps an OnlineCompiler.io {@link RunResult} to our Judge0-compatible response model.
     *
     * Exit codes per OnlineCompiler OpenAPI spec:
     *   0   = success
     *   124 = time limit exceeded
     *   137 = killed (signal 9, typically memory limit)
     *   153 = output flood (signal 25)
     *   71  = too many processes
     *   -1  = sandbox/server failure
     */
    static ExecuteCodeResponse map(RunResult r, String language) {
        int exitCode = r.exitCode != null ? r.exitCode : ("success".equals(r.status) ? 0 : 1);
        String stdout = emptyToNull(r.output);
        String rawError = emptyToNull(r.error);
        String time = emptyToNull(r.time);
        Long memory = parseMemory(r.memory);

        if (exitCode == 0 && "success".equals(r.status)) {
            return ExecuteCodeResponse.builder()
                    .stdout(stdout)
                    .stderr(rawError)
                    .status("Accepted")
                    .statusId(CodeExecutionService.STATUS_ACCEPTED)
                    .time(time)
                    .memory(memory)
                    .build();
        }
        if (exitCode == 124) {
            return ExecuteCodeResponse.builder()
                    .stdout(stdout)
                    .stderr(rawError != null ? rawError : "Execution exceeded the time limit.")
                    .status("Time Limit Exceeded")
                    .statusId(CodeExecutionService.STATUS_TIME_LIMIT)
                    .time(time)
                    .memory(memory)
                    .build();
        }
        if (exitCode == -1) {
            return ExecuteCodeResponse.builder()
                    .stdout(stdout)
                    .stderr(rawError != null ? rawError : "The execution sandbox failed unexpectedly.")
                    .status("Internal Error")
                    .statusId(CodeExecutionService.STATUS_NOT_RUN)
                    .time(time)
                    .memory(memory)
                    .build();
        }
        if (exitCode == 137 || Integer.valueOf(9).equals(r.signal)) {
            return ExecuteCodeResponse.builder()
                    .stdout(stdout)
                    .stderr(rawError != null ? rawError : "Program was killed (memory or resource limit exceeded).")
                    .status("Runtime Error")
                    .statusId(CodeExecutionService.STATUS_RUNTIME_ERROR)
                    .time(time)
                    .memory(memory)
                    .build();
        }
        if (exitCode == 153 || Integer.valueOf(25).equals(r.signal)) {
            return ExecuteCodeResponse.builder()
                    .stdout(stdout)
                    .stderr(rawError != null ? rawError : "Program produced too much output.")
                    .status("Runtime Error")
                    .statusId(CodeExecutionService.STATUS_RUNTIME_ERROR)
                    .time(time)
                    .memory(memory)
                    .build();
        }
        if (exitCode == 71) {
            return ExecuteCodeResponse.builder()
                    .stdout(stdout)
                    .stderr(rawError != null ? rawError : "Program created too many processes.")
                    .status("Runtime Error")
                    .statusId(CodeExecutionService.STATUS_RUNTIME_ERROR)
                    .time(time)
                    .memory(memory)
                    .build();
        }

        // OnlineCompiler returns both compiler diagnostics and stderr in `error`.
        if (rawError != null && stdout == null && isLikelyCompileError(language, rawError)) {
            return ExecuteCodeResponse.builder()
                    .compileOutput(rawError)
                    .status("Compilation Error")
                    .statusId(CodeExecutionService.STATUS_COMPILATION_ERROR)
                    .time(time)
                    .memory(memory)
                    .build();
        }

        String stderr = rawError;
        if (stderr == null && r.signal != null) {
            stderr = "Terminated by signal " + r.signal;
        }
        return ExecuteCodeResponse.builder()
                .stdout(stdout)
                .stderr(stderr)
                .status("Runtime Error")
                .statusId(CodeExecutionService.STATUS_RUNTIME_ERROR)
                .time(time)
                .memory(memory)
                .build();
    }

    private static boolean isLikelyCompileError(String language, String error) {
        if (language == null || !COMPILED_LANGUAGES.contains(language)) return false;
        String lower = error.toLowerCase();
        return lower.contains("error:")
                || lower.contains("error[e")
                || lower.contains("error cs")
                || lower.contains("undefined reference")
                || lower.contains("cannot find symbol")
                || lower.contains("syntaxerror")
                || lower.contains("compile failed");
    }

    private static Long parseMemory(String mem) {
        if (mem == null || mem.isBlank()) return null;
        try {
            return Long.parseLong(mem.trim());
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private static ExecuteCodeResponse error(String status, String message) {
        return ExecuteCodeResponse.builder()
                .status(status)
                .statusId(CodeExecutionService.STATUS_NOT_RUN)
                .stderr(message)
                .build();
    }

    private static String emptyToNull(String s) {
        return (s != null && !s.isBlank()) ? s : null;
    }

    private static String snippet(String body) {
        if (body == null) return "";
        return body.length() > 300 ? body.substring(0, 300) + "..." : body;
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    static class RunResult {
        public String output;
        public String error;
        public String status;
        @JsonProperty("exit_code") public Integer exitCode;
        public Integer signal;
        public Boolean truncated;
        public String time;
        public String memory;
    }
}
