// Standalone Windows smoke test. Input is restricted to the fixture HWND.
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { setTimeout: wait } = require("node:timers/promises");
const driver = require("../app/native");
const { Guard } = require("../app/controls/guard");
const { platformAccess } = require("../app/controls/platform");
const access = platformAccess();
const child = spawn("powershell.exe", ["-NoProfile", "-STA", "-Command", `
Add-Type -AssemblyName System.Windows.Forms
$form = New-Object Windows.Forms.Form
$form.Text = 'Aifa target test'
$form.StartPosition = 'Manual'
$form.Location = New-Object Drawing.Point(10,10)
$form.Width = 400
$form.TopMost = $true
foreach ($name in 'First option','Second option') {
  $button = New-Object Windows.Forms.Button
  $button.Text = $name
  $button.SetBounds((10+160*$form.Controls.Count),40,154,60)
  $button.Add_Click({ [Console]::WriteLine($this.Text); $form.Close() })
  $form.Controls.Add($button)
}
$form.Add_Shown({$form.WindowState='Normal'; $form.Show(); $form.Activate(); [Console]::WriteLine($form.Handle.ToInt64())})
[Windows.Forms.Application]::Run($form)
`], {windowsHide:true,timeout:15000});
child.stderr.pipe(process.stderr);
(async () => {
  const [data] = await once(child.stdout,"data");
  const hwnd = BigInt(data.toString().trim());
  driver.focus(hwnd);
  await wait(300);
  const check = () => assert.equal(driver.active(), hwnd);
  check();
  const bounds = {x:0,y:0,width:1000,height:1000};
  const guard = new Guard({access,activeWindow:driver.active,bounds:()=>bounds,
    reviewMode:()=> "never",read:async()=> "fixture",patchMatches:()=>true});
  await guard.observe("fixture");
  let items = await guard.observation.map;
  check();
  if (!items.length) {
    const snapshot = await access.run("snapshot");
    check();
    console.log("Second snapshot controls:", snapshot?.controls?.length);
    guard.observation.map = items = require("../app/controls/map").controlMap(snapshot,bounds);
  }
  const first = items.find(i=>i.name==="First option");
  assert.ok(first);
  const wrong = {action:"click",x:first.x,y:first.y,target:"Missing option"};
  await assert.rejects(guard.aim(wrong,true),{changed:true});
  const step = await guard.aim({...wrong,target:"Second option"},true);
  const before = await guard.before(step,check,{usePointer:true});
  assert.equal(before.target.control.name,"Second option");
  const p = {x:step.x,y:step.y};
  check();
  driver.move(p);
  await guard.recheck(before,step,p);
  check();
  assert.equal(driver.pointerWindow(p),hwnd);
  assert.deepEqual(driver.pointerPosition(),p);
  assert.ok(!driver.pressing() && !driver.typing());
  const response = once(child.stdout,"data");
  driver.click(p,"left",1);
  assert.equal((await response)[0].toString().trim(),"Second option");
  console.log("Missing target blocked. Native second button received the click.");
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{
  access.close();
  child.kill();
});
