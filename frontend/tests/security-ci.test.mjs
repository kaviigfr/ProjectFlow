import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile, mkdtemp, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const workflow=await readFile(new URL('../../.github/workflows/security-ci.yml',import.meta.url),'utf8');
const guard=workflow.match(/python3 - backend\/target\/security-trivy\.json <<'PY'\n([\s\S]+?)\n          PY/)[1].replace(/^          /gm,'');
test('backend scanner uses post-build JAR mode and records packages for a fail-closed coverage check',()=>{
 assert.match(workflow,/trivy" rootfs "\$scan_dir"/);assert.match(workflow,/cp "\$\{jars\[0\]\}" "\$scan_dir\/"/);
 assert.match(workflow,/--list-all-pkgs/);assert.match(workflow,/--exit-code 1/);assert.doesNotMatch(workflow,/trivy" fs /);
});
test('the actual CI coverage guard accepts Java dependencies but rejects empty, skipped and incomplete scans',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'projectflow-ci-coverage-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const file=join(dir,'report.json');
 const packages=[{Name:'org.springframework:spring-core'},{Name:'org.postgresql:postgresql'}];
 for(const [report,expected] of [
  [{Results:[{Type:'jar',Packages:packages}]},0],
  [{},1], [{Results:[]},1], [{Results:[{Type:'jar',Packages:[]}]},1],
  [{Results:[{Type:'jar',Packages:packages.slice(0,1)}]},1],
  [{Results:[{Type:'pom',Packages:packages}]},1],
 ]){
  await writeFile(file,JSON.stringify(report));
  const result=spawnSync('python3',['-',file],{input:guard,encoding:'utf8'});
  assert.equal(result.status,expected,JSON.stringify(report)+': '+(result.error?.message||result.stderr));
 }
});

test('frontend CI generates Next route types before checking a clean checkout',()=>{
 const frontend=workflow.slice(workflow.indexOf('  frontend:'),workflow.indexOf('  secrets:'));
 const generate=frontend.indexOf('run: npx next typegen');
 const check=frontend.indexOf('run: npx tsc --noEmit');
 const build=frontend.indexOf('run: npm run build');
 assert.ok(generate>=0&&generate<check&&check<build,'generate route types before strict type checking and building');
 assert.doesNotMatch(frontend,/continue-on-error|ignoreBuildErrors/);
});
