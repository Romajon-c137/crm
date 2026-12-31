import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";
import { demoFingerprint, isDemoCurrent, writeDemo } from "./build-cache.mjs";

const fingerprint = await demoFingerprint();
if (process.argv.includes("--if-changed") && await isDemoCurrent(fingerprint)) {
  console.log("Demo unchanged");
  process.exit(0);
}

const here = resolve("mirror");
const alias = Object.fromEntries(
  Object.entries({
    "next/navigation": "router.jsx",
    "next/link": "router.jsx",
    "next/image": "image.jsx",
    "@/i18n/navigation": "router.jsx",
    "@/lib/api": "api.js",
    "@/components/WazzupFrame": "inbox.jsx",
    "@/components/tenant-status-gate": "gate.jsx",
    "socket.io-client": "socket.js",
  }).map(([name, path]) => [name, resolve(here, path)]),
);
const bundle = await build({
  entryPoints: ["mirror/main.jsx"],
  bundle: true,
  format: "iife",
  write: false,
  outfile: "demo.js",
  minify: true,
  jsx: "automatic",
  alias,
  loader: { ".svg": "dataurl", ".png": "dataurl", ".jpg": "dataurl" },
  define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" },
  plugins: [
    {
      name: "dashboard-layout",
      setup(builder) {
        builder.onLoad({ filter: /CallJournal\.tsx$/ }, async ({ path }) => {
          const source = await readFile(path, "utf8");
          const listen = 'onClick={activate}';
          if (!source.includes(listen))
            throw new Error("Check demo recording adapter");
          return {
            contents:
              'import { unavailable } from "@/i18n/navigation";\n' +
              source.replace(listen, "onClick={unavailable}"),
            loader: "tsx",
          };
        });
        builder.onLoad(
          { filter: /client-call-provider\.tsx$/ },
          async ({ path }) => {
            const source = await readFile(path, "utf8");
            const link = '<a href={method.href!} onClick={close}><Phone />{method.label}</a>';
            if (!source.includes(link))
              throw new Error("Check demo dialer adapter");
            return {
              contents:
                'import { simulateCall } from "@/lib/api";\n' +
                source.replace(
                  link,
                  '<button type="button" onClick={()=>{simulateCall(number);close()}}><Phone />{method.label}</button>',
                ),
              loader: "tsx",
            };
          },
        );
        builder.onLoad(
          { filter: /\(dashboard\)\/layout\.tsx$/ },
          async ({ path }) => ({
            contents: (await readFile(path, "utf8")).replace(
              "async function Layout",
              "function Layout",
            ),
            loader: "tsx",
          }),
        );
      },
    },
  ],
});
const from = resolve("src/app/globals.css");
const styles = await postcss([
  tailwind({ base: resolve("src"), optimize: true }),
]).process(await readFile(from, "utf8"), { from });
const js = bundle.outputFiles.find(file => file.path.endsWith(".js")).text.replace(/<\/script/gi, "<\\/script");
const theme = await readFile("public/theme.css", "utf8");
const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'"><style>${theme}
${styles.css}
${bundle.outputFiles.find(file => file.path.endsWith(".css"))?.text ?? ""}</style></head><body class="antialiased"><div id="root"></div><script>
for(const key of ['localStorage','sessionStorage']){
 try{window[key].getItem('demo-probe')}catch{
 const data=new Map()
 Object.defineProperty(window,key,{value:{
 get length(){return data.size},key(i){return [...data.keys()][i]??null},
 getItem(k){return data.get(String(k))??null},setItem(k,v){data.set(String(k),String(v))},
 removeItem(k){data.delete(String(k))},clear(){data.clear()}
 }})
 }
}
</script><script>${js}</script></body></html>`;
await writeDemo(html, fingerprint);
