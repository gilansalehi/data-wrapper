// Browser parsing facts used to design SVG bindings; independent of the runtime.
import { expect, test } from '@playwright/test';

test('HTML parsing preserves SVG structure but folds custom binding attribute names', async ({ page }) => {
    await page.setContent(`<svg id="graphic" viewBox="0 0 10 10" $viewBox="bounds" $preserveAspectRatio="ratio">
        <circle id="dot" $stroke-width="width" @click="select"></circle>
        <foreignObject><div id="html-child">HTML</div></foreignObject>
    </svg>`);
    const facts = await page.evaluate(() => {
        const svg = document.querySelector('#graphic')!;
        const dot = document.querySelector('#dot')!;
        const child = document.querySelector('#html-child')!;
        let clicks = 0;
        dot.addEventListener('click', () => clicks++);
        dot.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        return {
            svgNamespace: svg.namespaceURI, circleNamespace: dot.namespaceURI,
            htmlNamespace: child.namespaceURI, attributeNames: svg.getAttributeNames(),
            staticViewBox: svg.getAttribute('viewBox'),
            binding: svg.getAttribute('$viewbox'), strokeBinding: dot.getAttribute('$stroke-width'),
            eventBinding: dot.getAttribute('@click'), clicks,
        };
    });
    expect(facts.svgNamespace).toBe('http://www.w3.org/2000/svg');
    expect(facts.circleNamespace).toBe('http://www.w3.org/2000/svg');
    expect(facts.htmlNamespace).toBe('http://www.w3.org/1999/xhtml');
    expect(facts.staticViewBox).toBe('0 0 10 10');
    expect(facts.attributeNames).toContain('$viewbox');
    expect(facts.attributeNames).toContain('$preserveaspectratio');
    expect(facts.binding).toBe('bounds');
    expect(facts.strokeBinding).toBe('width');
    expect(facts.eventBinding).toBe('select');
    expect(facts.clicks).toBe(1);
});

test('a template parsed inside SVG is not an HTMLTemplateElement', async ({ page }) => {
    await page.setContent(`<svg id="graphic"><template id="row" *for="item of items"><circle id="mark"></circle></template></svg>`);
    const facts = await page.evaluate(() => {
        const template = document.querySelector('#row')!;
        const circle = document.querySelector('#mark')!;
        const clone = circle.cloneNode(true) as Element;
        return { templateNamespace: template.namespaceURI, isHTMLTemplate: template instanceof HTMLTemplateElement,
            hasContent: 'content' in template, circleNamespace: circle.namespaceURI, circleParent: circle.parentElement?.id,
            cloneNamespace: clone.namespaceURI };
    });
    expect(facts).toEqual({ templateNamespace: 'http://www.w3.org/2000/svg', isHTMLTemplate: false,
        hasContent: false, circleNamespace: 'http://www.w3.org/2000/svg', circleParent: 'row',
        cloneNamespace: 'http://www.w3.org/2000/svg' });
});

test('template inside foreignObject uses HTML template semantics', async ({ page }) => {
    await page.setContent(`<svg><foreignObject><div><template id="row"><span>HTML</span></template></div></foreignObject></svg>`);
    const facts = await page.evaluate(() => {
        const template = document.querySelector('#row') as HTMLTemplateElement;
        return { namespace: template.namespaceURI, isHTMLTemplate: template instanceof HTMLTemplateElement,
            childNamespace: template.content?.firstElementChild?.namespaceURI };
    });
    expect(facts).toEqual({ namespace: 'http://www.w3.org/1999/xhtml', isHTMLTemplate: true,
        childNamespace: 'http://www.w3.org/1999/xhtml' });
});
