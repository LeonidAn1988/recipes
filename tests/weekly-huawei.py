"""Run the weekly planner on an isolated local origin on the connected Huawei.

The fixture serves public application files and uses only synthetic profile data.
It restores device rotation and the original foreground activity on exit.
"""
import argparse
import http.server
import json
import mimetypes
import queue
import re
import subprocess
import threading
import time
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
MODEL = "MNA-LX9"
PROBE = r"""
(() => {
  const root = document.querySelector('#weeklyPlannerRoot');
  const q = key => document.querySelector(key);
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const check = (condition, message) => { if (!condition) throw new Error(message); };
  async function until(fn, message) {
    for (let i = 0; i < 150; i++) { const result = fn(); if (result) return result; await pause(100); }
    throw new Error(message);
  }
  async function click(selector) {
    const el = await until(() => q(selector), 'Missing ' + selector);
    check(!el.disabled, 'Disabled ' + selector);
    el.scrollIntoView({ block: 'center' }); el.click(); await pause(120);
  }
  const action = (name, rest = '') => '#weeklyPlannerRoot [data-action="' + name + '"]' + rest;
  async function report(payload) {
    await fetch('/__weekly_result', { method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify(payload) });
  }
  function measure(label) {
    return { label, width: innerWidth, height: innerHeight, font: getComputedStyle(document.documentElement).fontSize,
      overflow: Math.max(document.documentElement.scrollWidth-innerWidth, root.scrollWidth-root.clientWidth) };
  }
  async function run() {
    document.documentElement.style.setProperty('font-size','125%','important');
    const metrics = [];
    await click('#tabBar [data-tab-view="menu"]');
    await click('#startWeeklyMenuBtn');
    const first = q('#weeklyPlannerRoot [data-family]');
    if (first && !first.checked) first.click();
    for (let i=0;i<4;i++) { metrics.push(measure('Questionnaire '+(i+1))); await click(action('next-step')); }
    metrics.push(measure('Questionnaire 5'));
    await click(`#weeklyPlannerRoot [data-path='["requirementsConfirmed"]']`);
    const start=performance.now();
    await click(action('generate'));
    await until(() => q(action('review-plan')), 'No generated plan');
    const generationMs = Math.round(performance.now()-start);
    check(weeklyStore.getPrivate().draft?.batches.length > 0, 'No dishes generated');
    metrics.push(measure('Portrait schedule'));
    await click(action('tab','[data-tab="shopping"]')); metrics.push(measure('Portrait shopping'));
    await click(action('tab','[data-tab="schedule"]'));
    await report({ stage:'portrait',metrics,generationMs });
    await until(() => innerWidth > innerHeight, 'No landscape');
    await pause(350);
    const landscape = [measure('Landscape schedule')];
    await click(action('entry-edit','[data-type="replace"]'));
    landscape.push(measure('Landscape replacement'));
    const selector='#weeklyPlannerRoot form[data-form="entry-recipe"] select[name="recipeId"]';
    const choice=await until(()=>q(selector), 'No replacement candidates');
    const option=Array.from(choice.options).find(item=>item.value);
    check(option, 'No alternative recipe');
    choice.value=option.value; choice.dispatchEvent(new Event('change',{bubbles:true}));
    await click('#weeklyPlannerRoot form[data-form="entry-recipe"] button[type="submit"]');
    await until(()=>!q(selector),'Replacement not applied');
    landscape.push(measure('Landscape after replacement'));
    await click(action('tab','[data-tab="shopping"]'));
    landscape.push(measure('Landscape shopping'));
    check(landscape.every(metric => metric.overflow <= 2), 'Landscape overflow');
    await report({ stage:'landscape', metrics:landscape });
  }
  window.addEventListener('load', () => run().catch(error => report({stage:'error',message:error.message})));
})();
"""


def adb(*args):
    return subprocess.check_output(["adb", "-d", *args], timeout=20).decode(errors="replace").strip()


def shell(*args):
    return adb("shell", *args)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.parse_args()
    if shell("getprop", "ro.product.model") != MODEL:
        raise RuntimeError("The expected Huawei is not connected")
    focus = re.search(r"mCurrentFocus=Window\{[^}]*?\s([\w.]+/[\w.$]+)\}", shell("dumpsys", "window"))
    initial_app = focus.group(1) if focus else None
    if "isKeyguardShowing=true" in shell("dumpsys", "window"):
        raise RuntimeError("Huawei is locked")
    rotation = shell("wm", "user-rotation").split()
    original_angle = shell("settings", "get", "system", "user_rotation")
    if rotation[0] != "free" or original_angle != "0":
        raise RuntimeError("Expected free portrait orientation before this test")
    events = queue.Queue()

    class Fixture(http.server.BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_GET(self):
            file = urlsplit(self.path).path.lstrip('/') or 'index.html'
            if not re.fullmatch(r'(?:index\.html|css/\w+\.css|js/\w+\.js|img/[\w/-]+\.(?:jpg|jpeg|png|webp)|icons/[\w-]+\.png|manifest\.webmanifest)', file):
                self.send_error(404)
                return
            item = ROOT / file
            if not item.is_file():
                self.send_error(404)
                return
            data = item.read_bytes()
            if file == 'index.html':
                data = data.replace(b'</body>', ('<script>'+PROBE+'</script></body>').encode())
            self.send_response(200)
            self.send_header('Content-Type', mimetypes.guess_type(file)[0] or 'application/octet-stream')
            self.send_header('Content-Security-Policy', "default-src 'self' data:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; worker-src 'none'; font-src 'self' data:; img-src 'self' data: blob:")
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_POST(self):
            if self.path != '/__weekly_result':
                self.send_error(404)
                return
            data = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
            events.put(data)
            self.send_response(204)
            self.end_headers()

    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Fixture)
    port = server.server_address[1]
    threading.Thread(target=server.serve_forever, daemon=True).start()
    reverse = f'tcp:{port}'
    browser_open = False
    try:
        adb('reverse', reverse, reverse)
        shell('am', 'start', '-a', 'android.intent.action.VIEW', '-d', f'http://127.0.0.1:{port}/', '-n', 'com.huawei.browser/.Main')
        browser_open = True
        portrait = events.get(timeout=65)
        if portrait['stage'] != 'portrait' or any(m['overflow'] > 2 for m in portrait['metrics']):
            raise RuntimeError(str(portrait))
        if portrait['metrics'][0]['width'] >= portrait['metrics'][0]['height']:
            raise RuntimeError('Test did not start in portrait')
        print(json.dumps(portrait, ensure_ascii=False), flush=True)
        shell('wm', 'user-rotation', 'lock', '1')
        landscape = events.get(timeout=35)
        if landscape['stage'] != 'landscape':
            raise RuntimeError(str(landscape))
        print(json.dumps(landscape, ensure_ascii=False), flush=True)
    finally:
        shell('wm', 'user-rotation', 'lock', original_angle)
        shell('wm', 'user-rotation', 'free')
        if browser_open and initial_app and not initial_app.startswith('com.huawei.browser/'):
            shell('am', 'start', '-n', initial_app)
        adb('reverse', '--remove', reverse)
        server.shutdown()
        server.server_close()
        print('Rotation restored; isolated test port removed.', flush=True)


if __name__ == '__main__':
    main()
