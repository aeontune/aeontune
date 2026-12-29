# ADR 0005: AI limits are claimed in the database before each request

Status: accepted, 2026-12-29. The edit and song routes of the hosted services use it since 0.1.71.

Context: AI requests cost money, and several instances of the API can run at the same time. Limits in the memory of one process are lost in a restart and do not hold across instances. Counting the cost only after an answer lets simultaneous requests pass the budget together.

Decision: one PostgreSQL function checks every limit and reserves the highest possible cost of a request before the provider is called. An advisory lock runs the claims one at a time. Afterwards the server settles the claim with the real cost. If the cost is unknown, or the server stops before it settles, the whole reservation counts as spent. A claim stops counting as running at its own time limit, so a crash cannot block a user for long.

The limits are one row in a table that only the database owner can change. The runtime role calls the functions and has no rights to the tables, as with the administrator grant. An administrator can turn AI off but not on.

Consequences: the budget holds as long as the server computes the highest cost correctly, so output tokens must be limited in every provider call. Unknown costs make the counted sum higher than the real one, never lower. Limits change without a deployment, but need database access. Claims wait for each other for a few milliseconds, which is small next to the time of a provider call. The database being unavailable refuses all AI requests. Usage rows link an account to the times and costs of its requests, without prompts or music. The privacy page says so.
