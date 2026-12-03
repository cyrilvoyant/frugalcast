"""Screenshots for Fig. 1 of the SoftwareX paper: the FrugalCast 1.6.0 page (same numbers as 1.5.3 for this job) served on
http://localhost:8792 from a copy that also holds jobs/ghi-h1.json. The job is loaded through the page's own file
input, run, and the plots are moved to 15 to 17 May 2025 (test days 206 to 208), three consecutive days, clear, intermediate and
cloudy, chosen before looking at the forecasts: roughness of a day = sum of |second differences| of hourly GHI / daily sum;
one day in the lowest 15 %, one between the 40th and 60th percentiles, one in the highest 15 %, daily peak >= 500 W/m2 for
all three. It is the only triplet of the test that meets this rule (roughness 0.108, 0.358, 0.939).
with the probabilistic views on (fan charts, reliability diagram, PIT histogram).
Output: figures/ghi-settings.png, ghi-results.png, ghi-series.png, ghi-fan.png, ghi-rel.png, ghi-pit.png."""
import os, sys
from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8792/'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'figures')
WIN = 206 * 24  # first target of test day 206 = 15 May 2025 00:00 UTC

with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1480, 'height': 1100}, device_scale_factor=2)
    pg.goto(URL)
    pg.evaluate("""async () => { const txt = await (await fetch('ghi-h1.json')).text(); const inp = document.getElementById('jobFile');
        const dt = new DataTransfer(); dt.items.add(new File([txt], 'ghi-h1.json', {type: 'application/json'})); inp.files = dt.files;
        inp.dispatchEvent(new Event('change', {bubbles: true})); }""")
    pg.wait_for_timeout(2500)
    pg.click('#go')
    pg.wait_for_timeout(800)
    if pg.evaluate("document.getElementById('rulesDlg').open"):
        pg.click('#rulesOk')
    pg.wait_for_function("document.getElementById('status').innerText.startsWith('Done')", timeout=180000)
    print(pg.evaluate("document.getElementById('status').innerText"))
    pg.wait_for_timeout(1000)
    if pg.evaluate("document.getElementById('citeDlg').open"):  # the page's citation reminder after a run
        pg.click('#citeOk')
        pg.wait_for_timeout(500)
    pg.evaluate(f"""() => {{ const w = document.getElementById('win'); w.value = '{WIN}';
        w.dispatchEvent(new Event('input', {{bubbles: true}})); w.dispatchEvent(new Event('change', {{bubbles: true}}));
        for (const v of ['fan', 'rel', 'pit']) {{ const c = [...document.querySelectorAll('#results input[type=checkbox]')].find(e => e.value === v); if (c && !c.checked) c.click(); }} }}""")
    pg.wait_for_timeout(2000)
    print(pg.evaluate("document.getElementById('win').parentElement.innerText.replace(/\\n/g, ' ')"))
    # score table and the notes under it (flag only for NICE > 1, change of 2026-12-02)
    box = pg.evaluate("""() => { const a = document.querySelector('#results table').getBoundingClientRect(),
        b = document.getElementById('chosen').getBoundingClientRect();
        return {x: Math.min(a.left, b.left) + scrollX - 4, y: a.top + scrollY - 4, width: Math.max(a.right, b.right) - Math.min(a.left, b.left) + 8,
                height: b.bottom - a.top + 8}; }""")
    pg.screenshot(path=os.path.join(OUT, 'ghi-table.png'), clip=box, full_page=True)
    print('saved ghi-table')
    for el, name in (('#series', 'ghi-series'), ('#dx-fan', 'ghi-fan'), ('#dx-rel', 'ghi-rel'), ('#dx-pit', 'ghi-pit')):
        loc = pg.locator(el)
        loc.scroll_into_view_if_needed()
        loc.screenshot(path=os.path.join(OUT, name + '.png'))
        print('saved', name)
    b.close()
