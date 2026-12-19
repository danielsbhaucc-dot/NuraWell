/**
 * 🎯 קלסיפיקטור תגובות משתמש — מסע NuraWell
 *
 * The regex layer lives in `response-classifier-fast.ts` (client-safe). The old LLM fallback
 * (classifyResponse / classifyResponseWithLlm) had no callers and was removed on 2026-12-19;
 * the chat's lane classifier decides everything else.
 */

import 'server-only';

export {
  classifyResponseFast,
  isReportingCategory,
  outcomeFromCategory,
  type ResponseCategory,
  type ResponseClassification,
  type ResponseClassifierContext,
  type ResponseConfidence,
  type TaskExecutionOutcomeFromCategory,
} from './response-classifier-fast';
