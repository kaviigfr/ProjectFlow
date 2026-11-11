import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { parseTheme, themeScript } from '../src/lib/theme.ts';
for (const [saved, systemDark, expected] of [[null,false,'dark'],['light',true,'light'],['dark',false,'dark'],['system',true,'dark'],['system',false,'light'],['invalid',false,'dark']]) {
  test(`pre-paint preference ${saved}, system dark ${systemDark}`, () => {
    const document={documentElement:{dataset:{}}};
    vm.runInNewContext(themeScript,{document,localStorage:{getItem:()=>saved},matchMedia:()=>({matches:systemDark})});
    assert.equal(document.documentElement.dataset.theme,expected);
  });
}
test('blocked storage and invalid preferences default safely',()=>{
  const document={documentElement:{dataset:{}}};
  vm.runInNewContext(themeScript,{document,localStorage:{getItem(){throw Error('blocked')}}});
  assert.equal(document.documentElement.dataset.theme,'dark');
  for(const value of [undefined,'','LIGHT','<script>',{},null]) assert.equal(parseTheme(value),'dark');
});
