# Cloudflare Pages deployment

The Cloudflare Pages Free project is connected to `thenirajshah/Unity-Engineering-` and publishes the `main` branch to `https://unity-engineering.pages.dev`.

1. In the Cloudflare dashboard, open Workers & Pages and create a Pages application using Git integration.
2. Authorize Cloudflare to access the Unity-Engineering repository and select it. Use `main` as the production branch.
3. Select the **None** framework preset, `npm run build` for the build command and `dist` for the output directory. Use the repository root as the root directory.
4. Deploy once and record the actual HTTPS `pages.dev` origin shown by Cloudflare.
5. The Cloudflare Pages build on `main` uses the production origin automatically. To override it, set `SITE_URL` as a **Production** environment variable without a trailing slash and redeploy. Previews should omit `SITE_URL`.
6. Open the production homepage, a detail route, the PDF and an invalid route. Check HTTPS, security headers, PDF delivery, legacy redirects, 404 status, `robots.txt` and `sitemap.xml`. Verify the email and WhatsApp drafts from a normal browser.

Cloudflare Pages takes care of TLS and deploys automatically from `main` once linked. Headers live in `public/_headers` and redirects are generated during build. No API keys or paid dependencies are needed.

For a one-off manual deployment, build first and upload the contents of `dist/` to a Pages Direct Upload project. Choose Git integration for automatic deployments.

Local and preview builds omit indexing unless `SITE_URL` is explicitly provided.

## Push the preserved Git history

When using a fresh checkout, verify that `origin` points to the dedicated repository before pushing.

```sh
git remote add origin https://github.com/thenirajshah/Unity-Engineering-.git
git push -u origin main
git push origin --tags
```

## Image admin

Open [the production image admin](https://studio.unity-engineering.pages.dev/admin/) in a current browser. Sign in to GitHub and create a fine-grained personal access token for the **Unity-Engineering-** repository only. Select **Repository permissions → Contents → Read and write** and choose an expiration. Paste the token into the production admin only. The application keeps the token in page memory and sends it directly to GitHub. Disconnect or reload to clear it.

Choose a product and select **Replace product photo** or **Add photo to gallery**. Upload a JPEG, PNG or WebP up to 15 MB, review the preview, confirm you can publish it and select **Publish image**. The browser optimizes the photo to WebP and creates a smaller version for wide images. Use the optional caption for gallery uploads. The admin saves image files and the catalogue or gallery metadata in a single GitHub commit. Cloudflare Pages publishes subsequent changes from `main`. The commit link is available immediately. The public gallery and catalogue update after the Cloudflare build completes.

Replacing a product photo updates its use on the website and retires its previous cover, component detail and drawing pair. Gallery uploads add a separate photo and keep the existing product photo. The downloadable PDF is refreshed separately by running the existing catalogue generation script. Git history keeps previous image versions.

The production domain is required for publishing. GitHub enforces repository and branch permissions. An account whose token cannot write to `main` receives a publishing error.

## Website editor

Open [Website Editor](https://studio.unity-engineering.pages.dev/admin/#website-editor). Pick a page, then click an element in the preview or select it in the sidebar. Existing public pages have editable text, links and image fields. Header and footer edits apply across the site. The editor supports light and graphite sections, an optional site accent, section reordering and text, image and call-to-action templates. Required sections such as the primary heading and enquiry form remain visible. Use **Product photos & gallery** for catalogue-wide equipment photo changes and gallery uploads.

Drafts stay in the browser. Image uploads are converted to WebP and included in the same commit as the website edits. Connect GitHub through the existing admin access form and select **Publish website**. The public site updates after Cloudflare finishes its build. If another editor has already saved changes, reload after the build to open the latest design.

`src/site-editor.json` stores the published edits. The static build applies them over the existing templates. Undo a published edit by reverting its GitHub commit or resetting the affected elements in the editor. Keep equipment models, catalogue data, navigation routes, business logic and CSS templates in source control.

Site Studio opens with the page canvas, its layer list and a selection inspector. Double-click text to type directly in the preview, then press Enter to apply or Escape to cancel. Select an image or link to access its contextual tool. Drag page layers by their handles on desktop, or use the Move up and Move down controls. **Add section** opens the visual section library. **Undo** and **Redo** apply to the current editing session.

### Add a page

Select **Add page** next to the page picker. Enter the page name, review the suggested URL slug and enter a short description. Choose the footer option if visitors should be able to find the page from the footer. Choose **Create draft page** to open it on the canvas, then use **Add section** to build the layout. Existing routes and reserved paths cannot be reused. The page becomes public at its own URL after **Publish website** and the Cloudflare build. The production sitemap includes published pages.

### Site design and page settings

Use **Site design** for palette presets or custom colours. Each role supports a colour picker and a six-digit hex value. Choose heading and body fonts and a button shape in the same panel. The palette panel flags low contrast combinations for body text, primary buttons and dark sections.

Open **Section colours and layout** in the inspector for local colours, spacing and alignment. Optional sections can be shown on just desktop or mobile. Newly inserted sections can be duplicated. Image sections support left or right placement, call-to-action buttons support a filled or outline style and FAQ and Feature Cards layouts have editable lists.

Use **Page settings** to set a search title and description, control indexing and update top-menu or footer placement for pages created in Site Studio. A page excluded from indexing stays accessible at its URL and is omitted from the sitemap. Use **Preview** to review the design and navigate internal page links before publishing.

### Animations

Select a section, text, image or button and open **Animation** in the Inspector or the floating toolbar. Choose a trigger, preset, easing, duration, delay and number of plays. The editor saves one effect per trigger on each target, so hover and click effects can coexist. **Play on canvas** tests the current settings. **Apply animation** saves them to the draft. Enter **Preview** to try the actual trigger, and use **Publish website** to deploy.

For **Custom keyframe code**, paste a CSS `@keyframes` block or an array of Web Animations keyframes in JSON. For example:

```css
@keyframes lift {
  from { transform: translateY(0); opacity: 1; }
  to { transform: translateY(-8px); opacity: .9; }
}
```

Supported properties include transform, translate, scale, rotate, transform-origin, opacity, colour, border radius, clip paths, filters and shadows. Use up to 20 keyframes. The editor validates the input and stores only animation data. Selectors, imports, URLs and executable scripts are excluded. Reduced-motion preferences disable programmed playback. Hover and keyboard focus are reversible, and normal links and buttons retain their actions.

### Visual placement and images

Select a section or element in the canvas. The canvas header shows the current selection, and the section name brings the outline back to the whole section.

Use a canvas **Add section** marker to choose the exact position for a template. On desktop the section library stays beside the canvas. Drag a template onto a highlighted boundary, or drag an existing Layers handle onto the canvas to move it. Choose a template by clicking it to insert at the named location. On mobile, tap a marker or use the Layers controls.

Select a canvas image, then choose **Change image**, or open the same **Image library** from the Inspector. Search or filter the thumbnails, preview a selection and edit its image description before choosing **Use image**. Uploads in this dialog are converted to WebP and remain in the browser draft until published. Cancel discards unconfirmed uploads. Undo reverts the chosen image and description together. Use **Product photos & gallery** when the same equipment photo should be updated across public pages.

### GSAP Vault homepage

The homepage adapts the MIT-licensed [Parallax Hero](https://github.com/jaydickinson/free-gsap-effects/tree/12b7c0c144276322f240464181255b448752e56b/parallax-hero) and [Image Clip Reveal](https://github.com/jaydickinson/free-gsap-effects/tree/12b7c0c144276322f240464181255b448752e56b/image-clip-reveal) source from GSAP Vault. The attribution and original MIT notice are in the published assets. The site uses Unity Engineering's existing equipment photos and copy.

The public homepage loads GSAP and ScrollTrigger 3.15.1 from pinned local copies of the official npm distribution. The vendor files retain their original notices and are subject to the [GSAP Standard License](https://gsap.com/community/standard-license/). The Site Studio visual animation builder continues to use its existing Web Animations implementation. Motion is fully optional on the public homepage, and native scrolling and reduced-motion preferences are preserved.

### Public website and Studio addresses

The public site builds from `main` at [unity-engineering.pages.dev](https://unity-engineering.pages.dev/). Cloudflare builds the editor from the `studio` branch at [the Studio address](https://studio.unity-engineering.pages.dev/admin/#website-editor). The media admin is at the same address without the editor fragment. The public build has an admin move page and the Studio build has the preview data and assets needed for editing. The Studio root redirects to its admin panel.

The `Sync Studio deployment branch` workflow fast-forwards `studio` to the latest `main` after a push. Cloudflare's preview branch controls must include `studio`. The workflow can also be dispatched manually to resync it. Both builds use the same repository and verified publishing flow. Token entry and publication are enabled on the dedicated Studio origin. Use the existing repository-scoped GitHub token there.

If you have an unpublished draft on the previous origin, open the public site's old `/admin/` route in the same browser, download its draft backup, then use **Import draft backup** in Site Studio. Drafts saved against a different published version require recovering against that version before resubmitting.
