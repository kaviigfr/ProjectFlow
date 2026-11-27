import { updateRecoveredPassword } from "@/lib/password-recovery";
import { passwordRecoveryDeps } from "@/lib/password-recovery-server";
export async function POST(request: Request) { return updateRecoveredPassword(request, passwordRecoveryDeps()); }
