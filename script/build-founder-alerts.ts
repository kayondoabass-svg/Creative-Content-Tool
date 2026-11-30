import {build} from "esbuild";
await build({entryPoints:["script/run-founder-alert-monitor.ts"],outfile:"dist/founder-alert-monitor.cjs",
  bundle:true,platform:"node",format:"cjs",minify:true,target:"node22"});
