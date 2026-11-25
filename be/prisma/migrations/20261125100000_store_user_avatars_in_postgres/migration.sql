CREATE TABLE "UserAvatar" (
    "userId" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "content" BYTEA NOT NULL,
    CONSTRAINT "UserAvatar_pkey" PRIMARY KEY ("userId"),
    CONSTRAINT "UserAvatar_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
