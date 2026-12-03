-- Refresh now authenticates by looking up the session via its (SHA-256) refresh token hash.
-- CreateIndex
CREATE UNIQUE INDEX "session_refreshTokenHash_key" ON "session"("refreshTokenHash");
