package com.projectflow.backend.api;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.*;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.*;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

@RestControllerAdvice
public class ApiErrors {
    public record Error(String code, String message) {}
    @ExceptionHandler(ApiException.class)
    ResponseEntity<Error> application(ApiException ex) {
        return ResponseEntity.status(ex.status).body(new Error(ex.code, ex.getMessage()));
    }
    @ExceptionHandler({MethodArgumentNotValidException.class, HttpMessageNotReadableException.class,
            MethodArgumentTypeMismatchException.class})
    ResponseEntity<Error> invalid(Exception ex) {
        return ResponseEntity.badRequest().body(new Error("INVALID_INPUT", "Request input is invalid."));
    }
    @ExceptionHandler(DataIntegrityViolationException.class)
    ResponseEntity<Error> constraint(DataIntegrityViolationException ex) {
        return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(new Error("DATA_CONFLICT", "The request conflicts with existing data."));
    }
}
