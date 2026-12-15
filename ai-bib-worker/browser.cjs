// Local seeded album, one public C1776 and protected matches.
const {chromium} = require("playwright");
const assert = require("node:assert/strict");
const web = "http://127.0.0.1:13003";
const album = process.env.ALBUM;
async function test() {
  const browser = await chromium.launch({channel:"chrome"});
  try {
    const owner = await browser.newPage();
    const guest = await browser.newPage({viewport:{width:390,height:844}});
    for (const page of [owner,guest]) {
      page.setDefaultTimeout(16000);
      page.on("pageerror", err=>console.error(err.message));
      page.on("response",r=>{ if (r.status()>=400) console.log(r.status(),new URL(r.url()).pathname); });
    }
    await owner.goto(web+"/dashboard/albums/"+album+"/view");
    await owner.frameLocator('iframe[title="积木账号登录与注册"]').getByRole("button",{name:"使用本地测试相册主登录"}).click();
    const sw=owner.getByRole("switch",{name:"号码牌找图"});
    await sw.waitFor();
    await owner.waitForFunction(()=>Array.from(document.querySelectorAll('[role=switch]')).some(b=>b.textContent.includes('号码牌') && !b.disabled));
    if(await sw.isChecked()) await sw.click();
    await guest.goto(web+"/albums/"+album+"/guest");
    await guest.getByRole("tab",{name:"人脸识别"}).waitFor();
    const tab=guest.getByRole("tab",{name:"号码牌"});
    assert.equal(await tab.count(),0);
    await sw.click();
    await owner.getByText("参赛号（1）",{exact:true}).nth(8).waitFor({timeout:45000});
    assert.equal(await owner.getByText(/已处理|游客只能按号码查找公开照片/).count(),0);
    assert.equal(await owner.getByRole("button",{name:"补扫 / 重试",exact:true}).count(),0);
    assert.equal(await owner.getByText("参赛号（1）",{exact:true}).count(),9);
    console.log("processed");
    await owner.locator("div.group").filter({hasText:"公开"}).first().click();
    await owner.getByRole("button",{name:"编辑",exact:true}).click();
    const input=owner.getByRole("textbox",{name:"参赛号码"});
    await input.fill("c1776");
    await owner.getByText("保存号码").click();
    await owner.getByText("人工",{exact:true}).waitFor();
    await input.fill("a001");
    await owner.getByText("添加号码").click();
    await owner.getByText("参赛号（2）",{exact:true}).waitFor();
    await owner.getByRole("button",{name:"删除号码 A001"}).click();
    await owner.getByRole("button",{name:"删除号码 A001"}).waitFor({state:"hidden"});
    await owner.getByText("参赛号（2）",{exact:true}).waitFor({state:"hidden"});
    await owner.getByRole("button",{name:"删除号码 C1776"}).click();
    await owner.getByText("参赛号（0）",{exact:true}).waitFor();
    await input.fill("C1776");
    await owner.getByText("添加号码").click();
    await owner.getByText("参赛号（0）",{exact:true}).waitFor({state:"hidden"});
    console.log("edited");
    await guest.reload();
    await tab.click();
    await guest.getByRole("textbox",{name:"参赛号码"}).fill("c1776");
    await guest.getByRole("button",{name:"查找照片"}).click();
    await guest.getByAltText("匹配的照片").waitFor();
    assert.equal(await guest.getByAltText("匹配的照片").count(),1);
    assert(await guest.evaluate(()=>document.body.scrollWidth<=innerWidth));
    await guest.getByRole("textbox",{name:"参赛号码"}).fill("1776");
    await guest.getByRole("button",{name:"查找照片"}).click();
    await guest.getByRole("heading",{name:"1776",exact:true}).waitFor();
    assert.equal(await guest.getByAltText("匹配的照片").count(),1);
    await guest.getByRole("button",{name:"选择",exact:true}).click();
    await guest.getByRole("button",{name:"全选",exact:true}).click();
    const archive=guest.waitForEvent('download');
    await guest.getByRole("button",{name:"打包下载"}).click();
    assert.equal(await (await archive).failure(),null);
    await owner.reload();
    await sw.click();
    await owner.getByRole('switch',{name:'号码牌找图',checked:false}).waitFor();
    assert.equal(await owner.getByText(/^参赛号（/).count(),0);
    await guest.reload();
    await guest.getByRole("tab",{name:"人脸识别"}).waitFor();
    assert.equal(await tab.count(),0);
    console.log("PASS owner switch, manual labels, guest mobile, ZIP, disable");
  } finally { await browser.close(); }
}
test().catch(e=>{console.error(e);process.exitCode=1;});
