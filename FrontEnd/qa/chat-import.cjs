const { chromium } = require("playwright-core");
const { build } = require("esbuild");
const fs = require("node:fs");
const assert = require("node:assert/strict");
async function run() {
  const result = await build({
    bundle: true,
    write: false,
    outfile: "demo.js",
    jsx: "automatic",
    stdin: {
      loader: "tsx",
      resolveDir: process.cwd(),
      contents: `
      import {createRoot} from "react-dom/client"
      import {QueryClient,QueryClientProvider} from "@tanstack/react-query"
      import {ChatImport} from "./src/components/chat-import/ChatImport"
      import {DropdownMenu,DropdownMenuTrigger,DropdownMenuContent} from "./src/components/ui/dropdown-menu"
      createRoot(document.querySelector("main")).render(<QueryClientProvider client={new QueryClient()}>{window.innerWidth===390?<ChatImport tenantId="demo" target={{kind:"contact",id:"demo"}} menu={item=><DropdownMenu><DropdownMenuTrigger>Меню</DropdownMenuTrigger><DropdownMenuContent>{item}</DropdownMenuContent></DropdownMenu>}/>:<ChatImport tenantId="demo"/>}</QueryClientProvider>)
    `,
    },
    plugins: [
      {
        name: "offline",
        setup(b) {
          b.onResolve(
            {
              filter:
                /^@\/(lib\/api|i18n\/navigation|components\/wa-calls\/phone)$/,
            },
            (a) => ({ path: a.path, namespace: "mock" }),
          );
          b.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
            contents: `
        export const useText=()=>ru=>ru, Link='a'
        const job=()=>({scope:window.innerWidth===390?'contact:demo':'existing',id:'test',channelId:'demo',phase:window.phase,total:2,chats:2,scanned:2,fetched:20,processed:window.phase==='done'?20:10,added:10,skipped:0})
        export const axiosInstance={
          get:async path=>({data:path.endsWith('channels')?{active:'demo',channels:[{channelId:'demo',phone:'+15550111111',provider:'astra',ready:true}]}:{job:window.phase?job():null}}),
          post:async()=>{window.phase='listing';return {data:{job:job()}}}
        }
      `,
          }));
        },
      },
    ],
  });
  const browser = await chromium.launch({ args: ["--no-sandbox"] });
  try {
    await Promise.all(
      [390, 1366].map(async (width) => {
        const page = await browser.newPage({
          viewport: { width, height: 800 },
        });
        page.setDefaultTimeout(9000);
        await page.route("**/*", (route) => {
          const file = new URL(route.request().url()).pathname;
          if (["/channels/whatsapp.svg", "/logo.svg"].includes(file))
            return route.fulfill({ path: "public" + file });
          return route.fulfill({
            contentType: "text/html",
            body: "<main></main>",
          });
        });
        await page.goto("http://demo.invalid/");
        if (width === 390)
          await page.evaluate(
            () => (document.documentElement.dataset.crmTheme = "dark"),
          );
        if (process.env.CHAT_QA_CSS) {
          const dir = process.env.CHAT_QA_CSS;
          for (const file of fs
            .readdirSync(dir)
            .filter((f) => f.endsWith(".css")))
            await page.addStyleTag({ path: dir + "/" + file });
        }
        await page.addStyleTag({ path: "public/theme.css" });
        await page.addStyleTag({
          content: result.outputFiles.find((f) => f.path.endsWith(".css")).text,
        });
        await page.addScriptTag({
          content: result.outputFiles.find((f) => f.path.endsWith(".js")).text,
        });
        if(width===390) await page.getByText("Меню").click();
        await page
          .getByRole(width===390 ? "menuitem" : "button", {
            name:
              width === 390
                ? "Импортировать историю этого чата"
                : "Начать импорт",
          })
          .click();
        for (const [phase, label] of [
          ["listing", "Ищем чаты"],
          ["reading", "Загружаем переписку"],
          ["saving", "Добавляем сообщения"],
          ["done", "Импорт завершён"],
        ]) {
          await page.evaluate((p) => (window.phase = p), phase);
          await page.getByText(label).waitFor();
          const dialog = page.getByRole("dialog");
          assert.ok(
            await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth + 1),
          );
          assert.ok(
            await dialog.evaluate(
              (d) => d.getAnimations({ subtree: true }).length > 0,
            ),
          );
          if (phase !== "done") {
            await page.keyboard.press("Escape");
            await page.mouse.click(2, 2);
            assert.ok(await dialog.isVisible());
            assert.equal(await dialog.getByRole("button").count(), 0);
          }
        }
        await page.getByText("Всё готово").click();
        await page.getByRole("dialog").waitFor({ state: "hidden" });
        console.log("PASS import dialog", width);
      }),
    );
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
