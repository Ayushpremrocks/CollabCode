package com.collabcode.service;

import com.collabcode.dto.ExecuteCodeRequest;
import com.collabcode.dto.ExecuteCodeResponse;

/**
 * Abstraction over a remote code execution provider.
 * Exactly one implementation is active at runtime based on {@code app.execution.provider}.
 */
public interface CodeExecutor {

    ExecuteCodeResponse execute(ExecuteCodeRequest request);

    boolean supportsLanguage(String language);
}
