"""Optional production smoke test. Run npm run build, then python3 tests/browser.py with Playwright Chromium."""
import json
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright

DIST = Path(__file__).resolve().parents[1] / 'dist'
ROOT = 'https://carfleet.test/pick_cars/'
KEY = 'carfleet.data.v1'


def serve(route):
    path = urlparse(route.request.url).path.removeprefix('/pick_cars/') or 'index.html'
    target = (DIST / path).resolve()
    if target.is_relative_to(DIST) and target.is_file():
        route.fulfill(path=target)
    else:
        route.abort()


def load(page, route, title):
    page.goto(ROOT + '#/' + route)
    page.locator('main').get_by_text(title, exact=True).first.wait_for()
    overflow = page.evaluate('document.documentElement.scrollWidth - innerWidth')
    assert overflow <= 1, (route, page.viewport_size, overflow)


def stored(page):
    return page.evaluate('key => JSON.parse(localStorage.getItem(key))', KEY)


def clear(page):
    page.get_by_role('button', name='清空数据', exact=True).click()
    page.get_by_role('button', name='确认清空', exact=True).click()


def check(browser):
    ctx = browser.new_context()
    ctx.set_default_timeout(5000)
    ctx.route('**/*', serve)
    errors = []
    ctx.on('page', lambda p: p.on('pageerror', lambda e: errors.append(str(e))))
    page = ctx.new_page()
    load(page, '', '重点候选对比')
    page.wait_for_function('key => localStorage.getItem(key) !== null', arg=KEY)
    seed = stored(page)
    assert seed['version'] == 3 and len(seed['vehicles']) == 11
    added = {v['id']: v for v in seed['vehicles']}
    assert added['v_tang3ev']['focusStatus'] == added['v_haishi08ev']['focusStatus'] == '观察中'
    assert added['v_tang3ev']['manualScores']['price'] is None
    sea_quote = next(q for q in seed['quotes'] if q['vehicleId'] == 'v_haishi08ev')
    assert sea_quote['cashDiscount'] == sea_quote['tradeInSubsidy'] == 0
    assert sea_quote['includeTradeIn'] is False
    section = page.locator('section').filter(has_text='重点候选对比').last
    assert all(model in section.inner_text() for model in ['S07', 'Q06', '海狮 06'])
    page.locator('summary').filter(has_text='暂时淘汰 / 已购买').filter(has_text='项').click()
    assert page.locator('details[open] details').count() > 0
    load(page, 'compare', '车型对比')
    page.get_by_label('高速续航比例').press('ArrowRight')
    row = page.locator('tr').filter(has_text='高速估算 · 71%')
    assert '497 km' in row.inner_text()
    assert page.locator('tr').filter(has_text='10%–80% 时间').inner_text().count('待核实') >= 3
    load(page, 'score', '评分模型')
    page.get_by_role('button', name='查看评分依据').first.click()
    page.get_by_text('自动参考分', exact=False).first.wait_for()
    load(page, 'cost', '用车成本')
    page.get_by_role('button', name='乐观', exact=True).click()
    page.wait_for_function("key => JSON.parse(localStorage.getItem(key)).settings.cost.residualScenario === 'optimistic'", arg=KEY)
    page.reload()
    page.get_by_label('待议价车型').select_option('v_q06')
    page.get_by_label('对比车型').select_option('v_s07')
    assert stored(page)['settings']['cost']['residualScenario'] == 'optimistic'
    assert page.locator('section').filter(has_text='落地价降多少能打平').last.locator('[aria-live]').inner_text()
    print('Scenario controls and score evidence OK')
    for width in [1366, 390]:
        page.set_viewport_size({'width': width, 'height': 900})
        for route, title in [('', '重点候选对比'), ('compare', '车型对比'), ('cost', '用车成本'),
                             ('score', '评分模型'), ('prices', '价格追踪'), ('garage', '车型库'), ('data', '数据管理')]:
            load(page, route, title)
        load(page, 'prices', '杭州新购 · 无置换估算')
        assert '12 月无置换现价待询' in page.locator('main').inner_text()
        print('Routes OK', width)
    old = dict(seed, version=1)
    old.pop('seedSalesThrough', None)
    q = next(v for v in old['vehicles'] if v['id'] == 'v_q06')
    q['specs']['body']['length'] = None
    q['provenance'].pop('body.length')
    raw = json.dumps(old, ensure_ascii=False)
    page.evaluate('([key, text]) => localStorage.setItem(key, text)', [KEY, raw])
    page.reload()
    page.wait_for_function('key => JSON.parse(localStorage.getItem(key)).version === 3', arg=KEY)
    load(page, 'data', '数据管理')
    assert next(v for v in stored(page)['vehicles'] if v['id'] == 'v_q06')['specs']['body']['length'] == 4837
    with page.expect_download() as download:
        page.get_by_role('button', name='下载升级前备份').click()
    assert download.value.path().read_text() == raw
    with page.expect_download() as download:
        page.get_by_role('button', name='导出完整 JSON', exact=True).click()
    exported = download.value.path().read_bytes()
    other = ctx.new_page()
    load(other, 'data', '数据管理')
    clear(page)
    page.wait_for_function('key => JSON.parse(localStorage.getItem(key)).vehicles.length === 0', arg=KEY)
    other.get_by_role('alert').filter(has_text='其他标签页').wait_for()
    other.close(run_before_unload=True)
    page.reload()
    load(page, '', '你的车库还是空的')
    assert not stored(page)['vehicles']
    load(page, 'data', '数据管理')
    page.locator('input[type=file]').first.set_input_files({'name':'test.json','mimeType':'application/json','buffer':exported})
    page.get_by_role('button', name='替换全部数据', exact=True).click()
    page.wait_for_function('key => JSON.parse(localStorage.getItem(key)).vehicles.length === 11', arg=KEY)
    assert not errors, errors
    ctx.close()
    print('Migration, downloads, multi-tab, clear/reload and import OK')


with sync_playwright() as playwright:
    chromium = playwright.chromium.launch()
    check(chromium)
    chromium.close()
