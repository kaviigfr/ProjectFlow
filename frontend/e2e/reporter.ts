import type { Reporter, TestCase, TestResult, FullResult } from '@playwright/test/reporter';
import { writeFileSync } from 'node:fs';

// Default reporters can expose fill arguments and request details. Publish only
// fixed scenario names, outcomes and durations, never errors/steps/attachments.
export default class SafeReporter implements Reporter {
  private results: { scenario: string; status: string; durationMs: number; failureAt?: string }[] = [];
  onTestEnd(test: TestCase, result: TestResult) {
    const names = ['01 Anonymous boundaries', '02 Login persistence and logout', '03 First workspace', '04 Project to task workflow', '05 Organization switching and projects', '06 Task assignment and updates', '07 Sprint lifecycle', '08 Membership and invitation permissions', '09 Cross-organization project and task isolation', '10 Comments and notification isolation', '11 Sprint permissions and unfinished completion', '12 Lost session denies protected reads and writes'];
    const scenario = names.includes(test.title) ? test.title : 'unknown scenario';
    const failureAt = result.errors.map(error => error.stack?.match(/(?:workflows\.spec|business\.spec|authorization\.spec|fixtures|helpers)\.ts:\d+:\d+/)?.[0]).find(Boolean);
    this.results.push({ scenario, status: result.status, durationMs: result.duration, failureAt });
  }
  onEnd(result: FullResult) {
    const summary = { status: result.status, tests: this.results };
    if (process.env.PROJECTFLOW_E2E_RESULT) {
      writeFileSync(process.env.PROJECTFLOW_E2E_RESULT, JSON.stringify(summary), { mode: 0o600 });
    }
    process.stdout.write(JSON.stringify(summary) + '\n');
  }
}
