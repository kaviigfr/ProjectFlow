import { connection } from "next/server";
import { recoveryCallback } from "@/lib/password-recovery";
import { passwordRecoveryDeps } from "@/lib/password-recovery-server";

export async function GET(request: Request) {
  await connection();
  return recoveryCallback(request, passwordRecoveryDeps());
}
