// R7: Generated from api/openapi.yaml; kept together to preserve references.
// Regenerate with npm run api:generate; do not edit by hand.
export interface paths {
    "/auth/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Begin confidential Library sign-in (code, S256 PKCE, state, nonce; form_post)
         * @description return_to is a same-origin absolute path (default /); prompt=none requests silent sign-in. Sets a five-minute host-only __Host-library-flow cookie. Provider errors return to the validated local path without establishing a session.
         */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Redirect to the configured HTTPS account issuer */
                303: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid return path or prompt */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Identity configuration unavailable */
                503: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/auth/callback": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Complete form_post from the exact provider Origin
         * @description Requires the browser flow cookie, state and code (or error=login_required), then consumes
         *     the transaction, exchanges code on loopback, validates HS256 signature/iss/aud/nonce/exp/iat/sid/sub
         *     and userinfo subject. Sets host-only __Host-library (Secure, HttpOnly, SameSite=Lax,
         *     Path=/, no Domain), 30 idle days with daily renewal. Provider/Forum cookies are ignored.
         *     Access follows the provider's live 90-idle-day session, renewed on use at most daily.
         *     The application's own session remains limited to 30 idle days. ID tokens last ten
         *     minutes only at sign-in; there are no refresh tokens. Silent authorization is the
         *     fallback when the provider actually ends access, not a ten-minute timer.
         */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/x-www-form-urlencoded": {
                        code?: string;
                        state: string;
                        /** @constant */
                        error?: "login_required";
                    };
                };
            };
            responses: {
                /** @description Validated local return path; no tokens in the URL */
                303: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid/replayed/expired flow */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Wrong callback Origin */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Provider unavailable */
                503: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/auth/logout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** End only this Library session; exact Library Origin required */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Local cookie revoked; offer the separate provider confirmation to sign out everywhere */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            global_logout_url: string;
                        };
                    };
                };
                /** @description Wrong Origin */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/companion": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Forward shared companion state with the Library session's access token */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Shared profile and owned items; no-store */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description No live local identity */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Account service unavailable */
                503: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/companion/catalog": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Public shared companion catalogue; no cookies forwarded */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Catalogue; ETag and public cache preserved */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Unchanged */
                304: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/companion/profile": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Forward profile changes after checking the exact Library Origin and local session */
        patch: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Updated shared profile */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid profile or item */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Sign-in required */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Origin or ownership refused */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        trace?: never;
    };
    "/companion/v1/{asset}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Public shared component assets (nested asset paths allowed; no cookies forwarded) */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    asset: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Component JS/art; provider public cache and MIME type preserved */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Missing or invalid path */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/account/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Shared identity through the local access token */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Shared Me */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Sign-in required */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Forward display-name change with exact Library Origin */
        patch: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Shared Me */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid name */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Sign-in required */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Wrong Origin */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Provider name-change budget exhausted; Retry-After preserved */
                429: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        trace?: never;
    };
    "/account/verification": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Current shared verification request */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Shared verification status */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Sign-in required */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        /** Forward a verification request with exact Library Origin */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Request opened */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid request */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Sign-in required */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Already verified or pending */
                409: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        /** Withdraw own verification request */
        delete: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Withdrawn */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Sign-in required */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/account/staff/verifications": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Provider staff queue/count through current local staff identity */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Provider queue or count; no-store */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Sign-in required */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Staff role required */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/account/staff/verifications/{request_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Forward staff decision with exact Library Origin and Idempotency-Key */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    request_id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Recorded/replayed provider decision */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Invalid decision/key */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Sign-in required */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Staff role or Origin refused */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Closed/conflicting request */
                409: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/account/staff/decisions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Provider monthly staff decision counts */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Count-only statistics */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Sign-in required */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Staff role required */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Service status, shown on the Ask page */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description OK */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Health"];
                    };
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/ask": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Answer a question, with citations
         * @description Retrieval works on the original-language (English) sources; only the
         *     answer is written in Chinese ("translate at the output end").
         *
         *     Streaming: when the request has `stream: true` AND the Accept header
         *     includes `text/event-stream`, respond with Server-Sent Events.
         *     Otherwise respond with a single JSON AskResponse. The frontend handles both.
         *
         *     SSE events, in this order (each `data:` is one JSON object on one line):
         *       event: meta       data: {"answer_id": "...", "model": ModelInfo}
         *       event: delta      data: {"text": "..."}            (repeated; concatenate)
         *       event: citations  data: {"citations": [Citation]}  (once, before done)
         *       event: done       data: {"covered": bool, "not_covered_reason": string|null, "spoiler_applied": SpoilerLimit|null}
         *       event: error      data: {"code": "...", "message": "..."}  (instead of done, on failure)
         *
         *     Answer text may contain [n] markers; every marker must match a
         *     citations[].n. Allowed Markdown in `answer`: paragraphs, - and 1. lists,
         *     > quotes, **bold**, *italic*, `code`, [text](https://… or /path) links.
         *     Raw HTML is not rendered.
         */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": components["schemas"]["AskRequest"];
                };
            };
            responses: {
                /** @description Answer (JSON, or SSE when streaming) */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["AskResponse"];
                        "text/event-stream": string;
                    };
                };
                /** @description Invalid request. `message` is shown to the user, so write it in Chinese. */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Error"];
                    };
                };
                /** @description Rate limited. Send a Retry-After header (seconds). */
                429: {
                    headers: {
                        "Retry-After"?: number;
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Error"];
                    };
                };
                /** @description Temporarily unavailable (model provider down, index rebuilding…) */
                503: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Error"];
                    };
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/answers/{answer_id}/feedback": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Thumbs up / down on an answer */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    answer_id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": components["schemas"]["AnswerFeedback"];
                };
            };
            responses: {
                /** @description Stored */
                204: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Unknown answer_id */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/feedback": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Problem report about a translated page or paragraph
         * @description Sent from the "报告问题" dialog on reading pages. Store it for the translation team.
         */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": components["schemas"]["PageFeedback"];
                };
            };
            responses: {
                /** @description Stored */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            id: string;
                        };
                    };
                };
                /** @description Invalid */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Error"];
                    };
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/me": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The logged-in reader */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description OK */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Me"];
                    };
                };
                /** @description Not logged in (code: login_required) */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Error"];
                    };
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /** Change the display name */
        patch: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        name: string;
                    };
                };
            };
            responses: {
                /** @description OK */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Me"];
                    };
                };
                /** @description Name taken or not allowed (code: bad_name) */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Error"];
                    };
                };
            };
        };
        trace?: never;
    };
    "/progress/sync": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Merge locally earned progress into the account
         * @description The site keeps progress in the browser for readers without an account and sends it
         *     here after login, and then whenever it changes, in batches of at most 2000 events.
         *     Apply api/progression.yaml to the events. Deduplicate them: one check-in per day, one
         *     read per piece, one calibration per question and month (q plus the YYYY-MM of `at` in
         *     Asia/Shanghai; the site sends only the first answer per month), and only question ids
         *     from the /lab/ bank. Skip events that are impossible, such as unknown pieces or times
         *     more than 10 minutes in the future (readers' clocks drift); skip them one by one, so
         *     one bad event never rejects the rest of the batch. No further anti-cheat is wanted
         *     (AGENTS.md §2).
         */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        events: components["schemas"]["ProgressEvent"][];
                    };
                };
            };
            responses: {
                /** @description Merged; the authoritative totals */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Progress"];
                    };
                };
                /** @description Not logged in */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Error"];
                    };
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/progress": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** The account's progress */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description OK */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Progress"];
                    };
                };
                /** @description Not logged in */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Error"];
                    };
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/exams": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Exams and their state for the logged-in reader
         * @description Exam files are content/exams/<id>.yaml. The site lists them without answers.
         */
        get: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description OK */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["ExamState"][];
                    };
                };
                /** @description Not logged in */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Error"];
                    };
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/exams/{exam_id}/start": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Start an attempt; returns the questions without answers
         * @description If the reader already has an unexpired attempt at this exam (they reloaded the page),
         *     return that attempt again, same questions and expires_at, instead of refusing.
         */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    exam_id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Attempt started */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["ExamAttempt"];
                    };
                };
                /** @description Not logged in */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Error"];
                    };
                };
                /** @description Not available yet, or in cooldown (codes: exam_locked, exam_cooldown) */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Error"];
                    };
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/exams/{exam_id}/submit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Submit answers; graded by the backend
         * @description Accept a submission up to 60 seconds after expires_at: the page submits itself when the
         *     timer reaches zero, and that request must not be lost to network delay.
         */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    exam_id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        attempt_id: string;
                        /** @description Question id → answer: option index, list of indexes (multi), boolean (truefalse) */
                        answers: {
                            [key: string]: unknown;
                        };
                    };
                };
            };
            responses: {
                /** @description Graded */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["ExamResult"];
                    };
                };
                /** @description Unknown or expired attempt (code: bad_attempt) */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Error"];
                    };
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/comments/summary": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Comment counts for one page, for the paragraph markers */
        get: {
            parameters: {
                query: {
                    /** @description Piece key, e.g. library/noticing-confusion or fiction/hpmor/008 */
                    piece: string;
                };
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description OK */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["CommentSummary"];
                    };
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/comments": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Comments on a page, newest or top first
         * @description Top-level comments with their replies inline (one level of nesting).
         */
        get: {
            parameters: {
                query: {
                    piece: string;
                    /** @description p-N for one paragraph; "page" for piece-level comments only; "paragraphs" for all paragraph comments; omit for everything */
                    block?: string;
                    sort?: "new" | "top";
                    cursor?: string;
                };
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description OK */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            items: components["schemas"]["Comment"][];
                            next_cursor: string | null;
                        };
                    };
                };
            };
        };
        put?: never;
        /** Post a comment or a reply */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": components["schemas"]["NewComment"];
                };
            };
            responses: {
                /** @description Created (status may be pending moderation) */
                201: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Comment"];
                    };
                };
                /** @description Empty or too long (code: bad_comment) */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Error"];
                    };
                };
                /** @description Not logged in (code: login_required) */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Error"];
                    };
                };
                /** @description Level too low (code: level_required, with required_level) */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Error"];
                    };
                };
                /** @description Too many comments; see Retry-After */
                429: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Error"];
                    };
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/comments/{comment_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        /** Delete your own comment */
        delete: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    comment_id: string;
                };
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Deleted (replies stay; the comment shows as 已删除) */
                204: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not yours */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Error"];
                    };
                };
            };
        };
        options?: never;
        head?: never;
        /** Edit your own comment (within 15 minutes of posting) */
        patch: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    comment_id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        body: string;
                    };
                };
            };
            responses: {
                /** @description OK */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Comment"];
                    };
                };
                /** @description Not yours or too late (code: forbidden) */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Error"];
                    };
                };
            };
        };
        trace?: never;
    };
    "/comments/{comment_id}/vote": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Upvote (1) or remove your vote (0) */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    comment_id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @enum {integer} */
                        value: 0 | 1;
                    };
                };
            };
            responses: {
                /** @description OK */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            votes: number;
                            /** @enum {integer} */
                            my_vote: 0 | 1;
                        };
                    };
                };
                /** @description Not logged in */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Error"];
                    };
                };
                /** @description Level too low (code: level_required, with required_level) */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Error"];
                    };
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/comments/{comment_id}/report": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Report a comment to the moderators */
        post: {
            parameters: {
                query?: never;
                header?: never;
                path: {
                    comment_id: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @enum {string} */
                        reason: "spam" | "abuse" | "spoiler" | "illegal" | "other";
                        note?: string;
                    };
                };
            };
            responses: {
                /** @description Stored */
                204: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Not logged in */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["Error"];
                    };
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/comment-reports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Open comment reports, grouped by comment; no reporter identities
         * @description Moderator or owner only. CORS credentials allowed for NOBODY_DESK_ORIGIN only. count=1 returns counts-only backlog, UTC weekly decisions and monthly decision counts instead of report bodies.
         */
        get: {
            parameters: {
                query?: {
                    count?: "1";
                    month?: string;
                };
                header?: never;
                path?: never;
                cookie?: never;
            };
            requestBody?: never;
            responses: {
                /** @description Reports or count-only dashboard */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": components["schemas"]["StaffCommentReport"][] | components["schemas"]["StaffCommentCounts"];
                    };
                };
                /** @description Invalid count or month */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Sign in */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description staff_only or bad_origin */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/staff/comment-reports/{commentId}": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                commentId: string;
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** Apply the same moderation and accounting transaction as the operator CLI */
        post: {
            parameters: {
                query?: never;
                header: {
                    "Idempotency-Key": string;
                };
                path: {
                    commentId: string;
                };
                cookie?: never;
            };
            requestBody: {
                content: {
                    "application/json": {
                        /** @enum {string} */
                        action: "approve" | "remove" | "ban";
                    };
                };
            };
            responses: {
                /** @description Applied or replayed; all report notes erased */
                200: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content: {
                        "application/json": {
                            id: string;
                            /** @enum {string} */
                            status: "visible" | "deleted";
                            /** @description A Library-only ban */
                            banned: boolean;
                        };
                    };
                };
                /** @description Invalid body/key or deleted comment cannot be approved */
                400: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Sign in */
                401: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description staff_only or missing/wrong Origin */
                403: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description Unknown comment */
                404: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
                /** @description own_item */
                409: {
                    headers: {
                        [name: string]: unknown;
                    };
                    content?: never;
                };
            };
        };
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        /**
         * @description hpmor   = HPMOR text + discussion of it (reviews, Reddit) + library pages that discuss it
         *     library = the site's library (content/articles, podcasts) and their English originals
         *     all     = everything
         * @enum {string}
         */
        Scope: "hpmor" | "library" | "all";
        SpoilerLimit: {
            /** @description Work key, e.g. "hpmor" (site/src/config.ts ASK.works) */
            work: string;
            /**
             * @description Last chapter the reader has finished. 0 = not started (premise only).
             *     null = finished, no limit. The backend must not use or reveal any
             *     passage tagged with a later chapter, from any source type.
             */
            max_chapter: number | null;
        };
        Turn: {
            /** @enum {string} */
            role: "user" | "assistant";
            content: string;
        };
        /** @description The paragraph or page the reader asked about ("就这段提问"), if any. */
        AskContext: {
            title: string;
            /** @description Site path with anchor, e.g. /fiction/hpmor/008/#p-12 */
            url: string;
            /** @description Paragraph anchor, e.g. p-12 (see docs/CONTENT_FORMAT.md) */
            block_id?: string;
            text_zh?: string;
            text_en?: string;
        };
        AskRequest: {
            question: string;
            scope: components["schemas"]["Scope"];
            spoiler: components["schemas"]["SpoilerLimit"] | null;
            /** @description Previous turns in this conversation (oldest first), for follow-up questions. */
            history: components["schemas"]["Turn"][];
            context: components["schemas"]["AskContext"] | null;
            stream: boolean;
        };
        /** @enum {string} */
        SourceType: "hpmor" | "article" | "reddit" | "review" | "podcast" | "faq" | "other";
        Citation: {
            n: number;
            source_type: components["schemas"]["SourceType"];
            title: string;
            /** @description Original location (LessWrong, Reddit, Goodreads…) */
            url: string | null;
            /**
             * @description Page on this site that hosts a translation of the cited passage, with
             *     paragraph anchor when known, e.g. /library/noticing-confusion/#p-3.
             *     Build it from content/ paths (docs/CONTENT_FORMAT.md#urls).
             */
            local_url: string | null;
            chapter: number | null;
            author: string | null;
            /** @description ISO date, e.g. 2015-03-14 */
            date: string | null;
            /** @description Short original quote (keep it short; one to three sentences) */
            quote_en: string | null;
            /** @description Chinese rendering of quote_en */
            quote_zh: string | null;
            /**
             * @description true if quote_zh was taken from a human-reviewed translation in content/
             *     (meta.yaml status reviewed or polished); false if machine-translated now.
             */
            quote_zh_reviewed: boolean;
        };
        ModelInfo: {
            /** @description Shown next to every answer, e.g. "DeepSeek-V3" */
            name: string;
            /** @description e.g. deepseek, zhipu */
            provider: string;
            /** @description Registration/filing number to display, if any */
            filing: string | null;
        };
        AskResponse: {
            answer_id: string;
            /** @description Chinese Markdown with [n] citation markers */
            answer: string;
            /** @description false when the sources do not support an answer; the answer then says so instead of guessing. */
            covered: boolean;
            /**
             * @description Optional. Why covered is false: no_evidence = nothing relevant was found;
             *     spoiler = answering would reveal chapters beyond spoiler.max_chapter;
             *     out_of_scope = the question is outside what this site covers.
             *     null or absent when covered is true.
             * @enum {string|null}
             */
            not_covered_reason?: "no_evidence" | "spoiler" | "out_of_scope" | null;
            citations: components["schemas"]["Citation"][];
            model: components["schemas"]["ModelInfo"];
            /** @constant */
            ai_generated: true;
            spoiler_applied: components["schemas"]["SpoilerLimit"] | null;
        };
        AnswerFeedback: {
            /** @enum {string} */
            rating: "up" | "down";
            reasons?: ("wrong" | "spoiler" | "bad_translation" | "not_helpful" | "other")[];
            comment?: string;
        };
        PageFeedback: {
            /** @description Site path, e.g. /library/noticing-confusion/ */
            page_url: string;
            page_title: string;
            /** @description Paragraph anchor (p-N), or null for the whole page */
            block_id: string | null;
            /** @enum {string} */
            kind: "mistranslation" | "terminology" | "typo" | "source_changed" | "other";
            message: string;
            suggestion: string | null;
            contact: string | null;
            text_zh: string | null;
            text_en: string | null;
        };
        Health: {
            /** @description Human-readable reasons for degraded retrieval; account mail is configured in the shared service. */
            warnings?: string[];
            /** @enum {string} */
            status: "ok" | "degraded";
            model: components["schemas"]["ModelInfo"];
            /** Format: date-time */
            index_updated_at: string | null;
            /** @description Indexed passages per source type, e.g. {"hpmor": 4200, "reddit": 12000} */
            sources: {
                [key: string]: number;
            };
            /** @description Only the mock sets this. */
            mock?: boolean;
        };
        Error: {
            error: {
                code: string;
                /** @description Shown to users; write it in Chinese. */
                message: string;
                /** @description With code level_required */
                required_level?: number;
            };
        };
        Me: {
            id: string;
            /** @description Display name */
            name: string;
            /** @description Clearance level, see api/progression.yaml */
            level: number;
            xp: number;
            /** Format: date */
            joined: string;
            trust: number;
            roles: ("owner" | "editor" | "moderator")[];
        };
        ProgressEvent: {
            /** @constant */
            type: "checkin";
            /**
             * Format: date
             * @description Day in Asia/Shanghai
             */
            date: string;
        } | {
            /** @constant */
            type: "read";
            /** @description Piece key */
            key: string;
            /** Format: date-time */
            at: string;
            active_seconds: number;
            /** @description What the site computed; the backend recomputes */
            xp?: number;
        } | {
            /** @constant */
            type: "calibration";
            /** @description Question id from the /lab/ bank */
            q: string;
            conf: number;
            correct: boolean;
            /** @description YYYY-MM or a full date-time */
            at: string;
        } | {
            /** @constant */
            type: "drill";
            /** @description Drill id (content/drills/<id>.yaml) */
            id: string;
            score: number;
            /** Format: date-time */
            at: string;
            /** @description Only reflection questions: earns `drill` XP, never `drill_best`, and its score (0) is not a result */
            ungraded?: boolean;
        };
        Progress: {
            xp: number;
            level: number;
            /** @description XP needed for the next level; null at the top */
            next_level_xp: number | null;
            /** @description Exam id gating the next level, if any */
            next_exam?: string | null;
            /** @description XP by source: checkin, read, calibration, drill, comment, upvote, report, exam */
            breakdown: {
                [key: string]: number;
            };
            /** @description Piece keys credited as read */
            read: string[];
            checkin_days: number;
            /** @description Current consecutive days */
            streak: number;
        };
        ExamState: {
            id: string;
            title: string;
            /** @description Passing promotes to this level */
            level: number;
            /** @enum {string} */
            status: "locked" | "available" | "cooldown" | "passed";
            /** @description Why it is locked, in Chinese, e.g. 还需 120 经验 */
            missing?: string | null;
            best_score?: number | null;
            /** Format: date-time */
            retry_at?: string | null;
        };
        ExamAttempt: {
            attempt_id: string;
            exam_id: string;
            pass_ratio: number;
            /** @description Seconds */
            time_limit?: number | null;
            /** Format: date-time */
            expires_at?: string | null;
            questions: {
                id: string;
                /** @enum {string} */
                kind: "single" | "multi" | "truefalse";
                /** @description Question text (Markdown subset) */
                q: string;
                options?: string[];
            }[];
        };
        ExamResult: {
            passed: boolean;
            /** @description Share correct, 0–1 */
            score: number;
            results: {
                id: string;
                correct: boolean;
                explain?: string | null;
                /** @description Site path where the answer is explained, e.g. /library/x/#p-3 */
                ref?: string | null;
            }[];
            level_before: number;
            level_after: number;
            /** @description Account XP after grading */
            xp?: number;
            /** Format: date-time */
            retry_at?: string | null;
        };
        CommentSummary: {
            piece: string;
            total: number;
            /** @description Piece-level (chapter) comments */
            page: number;
            /** @description p-N → number of visible comments on that paragraph (replies included) */
            by_block: {
                [key: string]: number;
            };
        };
        NewComment: {
            piece: string;
            /** @description p-N, or null for a piece-level comment */
            block: string | null;
            /** @description The block's data-fp at the time of writing */
            fingerprint: string | null;
            /** @description Reply to this comment (a top-level one) */
            parent_id: string | null;
            /** @description Plain text; the site renders a small Markdown subset */
            body: string;
        };
        Comment: {
            id: string;
            piece: string;
            block: string | null;
            /** @description The paragraph changed since the comment was written */
            stale: boolean;
            parent_id: string | null;
            author: {
                id: string;
                name: string;
                level: number;
            };
            /** @description Plain text as written; empty when deleted */
            body: string;
            /** Format: date-time */
            created: string;
            /** Format: date-time */
            edited?: string | null;
            /** @enum {string} */
            status: "visible" | "pending" | "deleted";
            votes: number;
            /** @enum {integer} */
            my_vote: 0 | 1;
            mine: boolean;
            /** @description Top-level comments only */
            replies?: components["schemas"]["Comment"][];
        };
        StaffCommentReport: {
            id: string;
            excerpt: string;
            author: {
                id: string;
                name: string;
            };
            url: string;
            reasons: {
                [key: string]: number;
            };
            /** Format: date-time */
            first: string;
            /** Format: date-time */
            last: string;
        };
        StaffCommentCounts: {
            count: number;
            /** Format: date-time */
            oldest: string | null;
            week: {
                decided: number;
                byDecision: {
                    decision: string;
                    count: number;
                }[];
            };
            month: {
                month: string;
                counts: {
                    decision: string;
                    reason: string | null;
                    count: number;
                }[];
            };
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export type operations = Record<string, never>;
