-- Add a wrong-guess counter to OTP so codes cannot be brute-forced.
ALTER TABLE "otp" ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0;
