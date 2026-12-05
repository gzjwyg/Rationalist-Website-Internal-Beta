// Wire aliases derive from the checked OpenAPI output; local screen/configuration types stay below.
import type { components } from './api.gen.ts';
type Wire = components['schemas'];

export type Scope = Wire['Scope'];
export type SpoilerLimit = Wire['SpoilerLimit'];
export type Turn = Wire['Turn'];
export type AskContext = Wire['AskContext'];
export type AskRequest = Wire['AskRequest'];
export type SourceType = Wire['SourceType'];
export type Citation = Wire['Citation'];
export type ModelInfo = Wire['ModelInfo'];
export type AskResponse = Wire['AskResponse'];
export type ApiError = Wire['Error'];
export type Health = Wire['Health'];
export type AnswerFeedback = Wire['AnswerFeedback'];
export type PageFeedback = Wire['PageFeedback'];
export type Me = Wire['Me'];
export type ProgressEvent = Wire['ProgressEvent'];
export type ServerProgress = Wire['Progress'];
export type ExamState = Wire['ExamState'];
export type ExamQuestion = Wire['ExamAttempt']['questions'][number];
export type ExamAttempt = Wire['ExamAttempt'];
export type ExamResult = Wire['ExamResult'];
export type CommentSummary = Wire['CommentSummary'];
export type NewComment = Wire['NewComment'];
export type Comment = Wire['Comment'];
