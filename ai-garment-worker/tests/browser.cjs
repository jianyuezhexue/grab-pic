// Run against a local album containing one public seed and matching protected photos.
const { chromium } = require("playwright");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { ALBUM, WEB, REFERENCE, ARTIFACTS } = process.env;
async function main() {
  assert.ok(["127.0.0.1", "localhost", "[::1]"].includes(new URL(WEB).hostname), "Local fixtures require a loopback web origin");
  const browser = await chromium.launch({ channel: "chrome", args: ["--use-fake-device-for-media-stream","--use-fake-ui-for-media-stream"] });
  // Owner and guest share the local IP's five search requests per minute.
  let nextSearchAt = Date.now();
  async function paceSearch(route) {
    const wait = Math.max(0, nextSearchAt - Date.now());
    nextSearchAt = Date.now() + wait + 12100;
    if (wait) await new Promise(resolve => setTimeout(resolve, wait));
    await route.continue();
  }
  try {
    const owner = await browser.newContext();
    await owner.route("**/guest/upper/{search,reference}", paceSearch);
    const page = await owner.newPage();
    await page.goto(WEB + "/dashboard/albums/" + ALBUM + "/view");
    await page
      .frameLocator('iframe[title="积木账号登录与注册"]')
      .getByRole("button", { name: "使用本地测试相册主登录" })
      .click();
    const toggle = page.getByRole("switch", { name: "开启服装找图" });
    await toggle.waitFor();
    await page.waitForFunction(() => !document.querySelector('[role="switch"]')?.disabled);
    if (!(await toggle.isChecked())) await toggle.click();
    await page.getByRole("switch", { checked: true }).waitFor();
    await page.getByAltText("相册照片").first().waitFor();
    await page.locator("div.group").filter({ hasText: "公开" }).first().click();
    const deadline = Date.now() + 150000;
    while (true) {
      await page.getByRole("button", { name: "显示上衣框", exact: true }).click();
      try {
        await page.locator("[data-garment-box]").first().waitFor({timeout: 3000});
        break;
      } catch (error) {
        if (Date.now() >= deadline) throw error;
      }
    }
    await page.getByRole("button", { name: "隐藏上衣框", exact: true }).click();
    assert.equal(await page.locator("[data-garment-box]").count(), 0);
    fs.mkdirSync(ARTIFACTS, { recursive: true });
    if (process.env.MULTI_KEY) {
      await page.goto(WEB + "/dashboard/albums/" + ALBUM + "/view");
      await page.locator('img[alt="相册照片"][src*="' + process.env.MULTI_KEY + '"]').click();
      await page.getByRole("button", { name: "显示上衣框", exact: true }).click();
      await page.locator("[data-garment-box]").nth(1).waitFor();
    }
    const guest = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    await guest.route("**/guest/upper/{search,reference}", paceSearch);
    const mobile = await guest.newPage();
    await mobile.goto(WEB + "/albums/" + ALBUM + "/guest");
    await mobile.getByAltText("公开照片").first().waitFor();
    assert.equal(await mobile.getByAltText("公开照片").count(), 1);
    await mobile.getByRole("button", {name: "拍摄自拍"}).click();
    await mobile.waitForFunction(() => document.querySelector("video")?.videoWidth > 0);
    await mobile.getByRole("button", {name: "拍照", exact: true}).click();
    await mobile.getByAltText("待裁剪的参考照片").waitFor();
    await mobile.getByRole("button", {name: "更换照片"}).click();
    await mobile.getByLabel("选择参考照片").setInputFiles(REFERENCE);
    await mobile.getByLabel("缩放", {exact:true}).fill("2");
    await mobile.getByText("调整匹配灵敏度").click();
    const threshold = mobile.getByRole("slider", {name: "匹配阈值"});
    assert.equal(await threshold.inputValue(), "0.55");
    await threshold.fill("0.61");
    await mobile.route("**/ai/search", async route => {
      const bytes = route.request().postDataBuffer();
      assert.ok(bytes.includes(Buffer.from('filename="face.jpg"')));
      assert.ok(bytes.includes(Buffer.from('name="match_threshold"\r\n\r\n0.61')));
      assert.ok(bytes.length < fs.statSync(REFERENCE).size);
      await route.fulfill({json:{matched_photo_ids:[]}});
    });
    const faceResponse = mobile.waitForResponse(res => res.url().endsWith("/search"));
    await mobile.getByRole("button", {name:"搜索相册"}).click();
    await faceResponse;
    await mobile.getByRole("tab", { name: "服饰识别" }).click();
    await mobile.getByRole("button", {name: "拍摄上装"}).click();
    await mobile.waitForFunction(() => document.querySelector("video")?.videoWidth > 0);
    await mobile.getByRole("button", {name: "拍照", exact: true}).click();
    await mobile.getByAltText("待裁剪的参考照片").waitFor();
    await mobile.getByRole("button", {name: "更换照片"}).click();
    await mobile.getByLabel("选择参考照片").setInputFiles(REFERENCE);
    const img = mobile.getByAltText("待裁剪的参考照片");
    await img.evaluate(el => el.decode());
    await mobile.locator(".reactEasyCrop_CropArea").scrollIntoViewIfNeeded();
    const frame = await mobile.locator(".reactEasyCrop_CropArea").boundingBox();
    const original = await img.boundingBox();
    const [x,y,w,h] = JSON.parse(process.env.CROP);
    const zoom = Math.min(frame.width/(w*original.width), frame.height/(h*original.height));
    await mobile.getByLabel("缩放",{exact:true}).fill(zoom.toFixed(2));
    const scaled = await img.boundingBox();
    const cx = frame.x + frame.width/2, cy = frame.y + frame.height/2;
    await mobile.mouse.move(cx,cy);
    await mobile.mouse.down();
    await mobile.mouse.move(cx + (0.5-x-w/2)*scaled.width, cy + (0.5-y-h/2)*scaled.height,{steps:12});
    await mobile.mouse.up();
    await mobile.screenshot({ path: ARTIFACTS + "/guest-crop.png" });
    const response = mobile.waitForResponse((res) =>
      res.url().endsWith("/upper/reference"),
    );
    await mobile.getByRole("button", { name: "搜索相册" }).click();
    const reference = await response;
    assert.ok(reference.request().postDataBuffer().includes(Buffer.from('name="match_threshold"\r\n\r\n0.61')));
    const matches = await reference.json();
    fs.writeFileSync(
      ARTIFACTS + "/reference-photo-ids.json",
      JSON.stringify(matches.map((m) => m.photo)),
    );
    assert.ok(matches.length >= 2, "guest must find protected photos");
    const markedIndex = process.env.MULTI_KEY ? matches.findIndex(m => m.viewUrl.includes(process.env.MULTI_KEY)) : 0;
    assert.ok(markedIndex >= 0, "expected marked garment in results");
    const marked = matches[markedIndex];
    await mobile.getByAltText("匹配的照片").nth(markedIndex).click();
    const downloaded = mobile.waitForEvent("download");
    await mobile.getByRole("button", { name: "下载这张照片", exact: true }).click();
    assert.equal(await (await downloaded).failure(), null);
    await mobile.screenshot({ path: ARTIFACTS + "/guest-result.png" });
    const nextSearch = mobile.waitForResponse(r => r.url().endsWith("/upper/search"));
    await mobile.getByRole("button", {name:"找相似上装", exact:true}).click();
    const next = await nextSearch;
    assert.equal(next.status(), 200);
    const payload = next.request().postDataJSON();
    assert.equal(payload.match_threshold, 0.61);
    assert.equal(payload.photo, marked.photo);
    assert.equal(payload.ticket, marked.ticket);
    const regionsResponse = await guest.request.get(WEB + "/api/albums/" + ALBUM + "/guest/upper/photos/" + payload.photo + "?ticket=" + payload.ticket);
    const {regions} = await regionsResponse.json();
    assert.equal(payload.garment, marked.garment);
    if (process.env.MULTI_KEY) assert.ok(regions.length > 1);
    assert.deepEqual(regions.find(r => r.id === payload.garment).box, marked.box);
    const updated = await next.json();
    assert.ok(updated.every(m => m.photo !== payload.photo));
    await mobile.waitForFunction(n => document.querySelectorAll('img[alt="匹配的照片"]').length === n, updated.length);
    assert.equal(await mobile.getByAltText("全屏查看").count(), 0);
    assert.equal(await mobile.locator("dialog[open]").count(), 0);
    assert.equal(await mobile.getByRole("tab", {name:"服饰识别"}).getAttribute("aria-selected"), "true");
    const details = await (
      await guest.request.get(WEB + "/api/albums/" + ALBUM + "/guest/details")
    ).json();
    const protectedPhoto = matches.find(
      (m) => !details.publicPhotos.some((p) => p.id === m.photo),
    );
    assert.ok(protectedPhoto, "expected a protected match");
    const seedUrl =
      WEB +
      "/api/albums/" +
      ALBUM +
      "/guest/upper/photos/" +
      protectedPhoto.photo;
    assert.equal((await guest.request.get(seedUrl)).status(), 404);
    assert.equal(
      (
        await guest.request.get(seedUrl + "?ticket=" + protectedPhoto.ticket)
      ).status(),
      200,
    );
    assert.equal(
      (
        await guest.request.get(
          seedUrl + "?ticket=00000000-0000-0000-0000-000000000000",
        )
      ).status(),
      404,
    );
    assert.equal(
      (
        await guest.request.get(
          seedUrl.replace(ALBUM, "00000000-0000-0000-0000-000000000000") +
            "?ticket=" +
            protectedPhoto.ticket,
        )
      ).status(),
      404,
    );
    await mobile.getByRole("tab", {name:"人脸识别"}).click();
    await mobile.getByAltText("公开照片").first().click();
    const fromPublic = mobile.waitForResponse(r => r.url().endsWith("/upper/search"));
    await mobile.getByRole("button", {name:"找相似上装", exact:true}).click();
    assert.equal((await fromPublic).status(), 200);
    await mobile.getByRole("heading", {name:"上装相似的照片"}).waitFor();
    assert.equal(await mobile.getByRole("tab", {name:"服饰识别"}).getAttribute("aria-selected"), "true");
    assert.equal(await mobile.getByAltText("全屏查看").count(), 0);
    await mobile.getByText("调整匹配灵敏度").click();
    assert.equal(await threshold.inputValue(), "0.61");
    await threshold.fill("0.35");
    const repeated = mobile.waitForResponse(r => r.url().endsWith("/upper/search"));
    await mobile.getByRole("button", {name:"重新搜索", exact:true}).click();
    const strict = await repeated;
    assert.equal(strict.status(), 200);
    assert.equal(strict.request().postDataJSON().match_threshold, 0.35);
    console.log(
      "PASS owner point-search, guest crop-search, protected result, mobile download; results:",
      matches.length,
    );
  } finally {
    await browser.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
