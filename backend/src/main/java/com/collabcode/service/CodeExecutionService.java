package com.collabcode.service;

import com.collabcode.dto.ExecuteCodeRequest;
import com.collabcode.dto.ExecuteCodeResponse;
import org.springframework.stereotype.Service;

import java.util.Set;

/**
 * Facade delegating code execution to the active {@link CodeExecutor} bean.
 *
 * Active provider is selected via {@code app.execution.provider} (env {@code EXECUTION_PROVIDER}):
 *   - {@code onlinecompiler} (default): OnlineCompiler.io REST API (requires ONLINECOMPILER_API_KEY)
 *   - {@code wandbox}: local-only opt-in via config; never used as an automatic fallback
 *
 * Status ids follow Judge0 conventions used by the frontend and AgentDebugService:
 * 3 Accepted, 5 Time Limit Exceeded, 6 Compilation Error, 11 Runtime Error, 0 not run.
 */
@Service
public class CodeExecutionService {

    public static final int STATUS_ACCEPTED = 3;
    public static final int STATUS_TIME_LIMIT = 5;
    public static final int STATUS_COMPILATION_ERROR = 6;
    public static final int STATUS_RUNTIME_ERROR = 11;
    public static final int STATUS_NOT_RUN = 0;

    public static final Set<String> EXECUTABLE_LANGUAGES = Set.of(
            "javascript", "typescript", "python", "java", "cpp", "c", "csharp",
            "go", "rust", "swift", "ruby", "php", "sql", "bash"
    );

    private final CodeExecutor executor;

    public CodeExecutionService(CodeExecutor executor) {
        this.executor = executor;
    }

    public static boolean isExecutable(String language) {
        return language != null && EXECUTABLE_LANGUAGES.contains(language);
    }

    public ExecuteCodeResponse execute(ExecuteCodeRequest request) {
        return executor.execute(request);
    }
}
