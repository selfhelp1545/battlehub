# BattleHub Merge & Change Log Guide (`MERGE_CHANGES_GUIDE.md`)

> **Purpose:** Har UI / frontend / compatibility change ka exact record. Jab aapke dost apne backend changes ke saath is code ko merge karein (chahe khud ya apne Antigravity se), to unhe **sirf ye file padhni hai** — isme har change ki exact file path, line numbers, UI rules, backend compatibility guards, aur exact code details likhe hain taaki koi bhi UI polish miss na ho.
>
> **Base Branch:** `shopecdiv-coder/BATTLEHUB` -> `playstore` (`ed41fac`, 2026-11-28)
> **Rule for Future Edits:** Is workspace me aage jo bhi change hoga, uska naya entry exact file paths, line ranges, aur **"Do Not Miss During Merge"** checklist ke saath is file me update kiya jayega.

---

## Quick File Map (Modified Over Base `ed41fac`)

| File | Why Modified | Key Symbols / Sections |
| :--- | :--- | :--- |
| `src/globals.css` | Text selection override + hidden scrollbar utility | `.select-text`, `.no-scrollbar` (`L82-L97`) |
| `src/api/entities.js` | Map `image_urls` safely to Supabase `community_posts.options` & filter non-existent columns | `create()` (`L528-L553`), `update()` (`L743-L760`) |
| `src/components/community/CreatePostModal.jsx` | Multi-photo upload (max 10) in selection order, swipe preview, reorder, `options` payload | `MAX_CAROUSEL_IMAGES`, `imageUrlsRef`, `moveImage`, `removeImageAt`, preview carousel |
| `src/components/community/CommunityFeed.jsx` | Text copy, 3-dot Copy button, Instagram feed carousel, fullscreen swipe & keys | `getPostImages`, `PostImageCarousel`, `handleCopyText`, fullscreen touch + keys |

---

## Instructions for Merging (For Friend / Antigravity)

Agar aap backend ke saath merge kar rahe hain:
1. Neeche diye gaye **har numbered change** ko verify karein.
2. Har change me **"Exact Code & UI Details"** aur **"Backend / Merge Guard"** dono check karein.
3. Kisi bhi file me `select-text`, `no-scrollbar`, `min-w-full shrink-0 snap-center snap-always`, `object-cover`, `#F35F03` accent dots, ya `postData.options` mapping ko galti se overwrite mat karein.

---

## Change #1 — Community Text Copy Fix (Selection + Long-Press + "Copy text" Menu)

### Problem Fixed
`src/Layout.jsx` (`L577-L581`) aur `src/globals.css` (`L53-L65`) app-wide `user-select: none` aur `* { -webkit-touch-callout: none }` lagate hain, jisse Community ke post captions, comments, aur replies mobile/desktop par copy nahi ho rahe the. Comments aur replies par `select-none` bhi laga tha.

### Exact Files & Lines Updated
1. **`src/globals.css` (`L82-L89`)**
   - `@layer base` ke andar `.select-text` aur `.select-text *` add kiya gaya with `!important` taaki ancestor `Layout.jsx` inline `userSelect: 'none'` aur `* { -webkit-touch-callout: none }` dono override hon:
   ```css
   .select-text,
   .select-text * {
     -webkit-user-select: text !important;
     -moz-user-select: text !important;
     -ms-user-select: text !important;
     user-select: text !important;
     -webkit-touch-callout: default !important;
   }
   ```
2. **`src/components/community/CommunityFeed.jsx`**
   - **Icon Import (`L8`):** `Copy` imported from `'lucide-react'`.
   - **Clipboard Helper (`L1227-L1246`):** `handleCopyText(text)` — `navigator.clipboard.writeText` use karta hai with hidden `<textarea>` + `document.execCommand('copy')` fallback for Android WebView, toast `'Text copied to clipboard'`, aur menu close (`setActiveMenuPostId(null)`).
   - **3-Dot Dropdown Menu (`L1445-L1454`):** Sabhi posts par (own + others) jab `post.text` ho, sabse upar `"Copy text"` button (`Copy` icon ke saath).
     - Important UI detail: `String(post.author_id) !== ...` check se **pehle** rakha hai taaki user apni khud ki post aur dusre ki post dono copy kar sake.
   - **Post Body Text (`L1522`):** `<p>` par `select-text cursor-text` add kiya.
   - **Poll / Quiz Option Text (`L1106`):** `<div className="flex items-center gap-2 select-text">` add kiya.
   - **Parent Comment Bubble (`L1799-L1816`):** Wrapper div se `select-none` hataya (`L1799`) aur comment `<p>` (`L1815`) par `select-text cursor-text` lagaya. Double/triple tap `onClick` handlers preserved hain.
   - **Reply Bubble (`L1869-L1889`):** Wrapper div se `select-none` hataya (`L1869`) aur reply `<p>` (`L1888`) par `select-text cursor-text` lagaya.

### Do Not Miss During Merge
- Agar friend ne `globals.css` replace ki ho, `.select-text, .select-text *` rule zaroor rakhein (`!important` ke bina Android WebView/iOS long-press copy kaam nahi karega).
- Comments aur replies par galti se `select-none` wapas mat lagana.

---

## Change #2 — Community Instagram-Style Multi-Photo Upload (Ordered) & Swipeable Carousel + Schema Fix

### Problem Fixed
1. `CreatePostModal.jsx` max 5 images leta tha aur sirf chhote thumbnails dikhata tha (no preview slider, no reorder), aur parallel upload completion se photo order / preview index jump ho sakta tha.
2. Live Supabase `community_posts` table me `image_urls`, `comments_count`, `correct_answer_index` columns nahi hain (live columns: `id, author_id, author_name, author_avatar, text, type, comments, created_date, dislikes, likes, viewers, updated_date, is_pinned, image_url, options, votes`).
3. `CommunityFeed.jsx` 2+ photos ko static `grid-cols-2` collage me dikhata tha, slide nahi hota tha, `touch-pan-x` vertical scroll ko rok sakta tha, aur fullscreen modal me mobile swipe / keyboard navigation nahi tha.

### Exact Files & Lines Updated
1. **`src/globals.css` (`L91-L97`)**
   - Horizontal carousel scrollbar chhupane ke liye `.no-scrollbar` utility:
   ```css
   .no-scrollbar::-webkit-scrollbar {
     display: none;
   }
   .no-scrollbar {
     -ms-overflow-style: none;
     scrollbar-width: none;
   }
   ```
2. **`src/api/entities.js` (`L528-L553` in `create`, `L743-L760` in `update`)**
   - Single unified `else if (table === 'community_posts')` block (koi duplicate `else if` block nahi):
   - `allowed` whitelist me sirf live Supabase columns rakhe gaye (`id, author_id, author_name, author_avatar, text, type, comments, created_date, dislikes, likes, viewers, updated_date, is_pinned, image_url, options, votes`), taaki first insert/update bina 400 retry ke pass ho.
   - `correct_answer_index` ko `options[idx].is_correct` me map karta hai (quizzes ke liye).
   - Agar `image_urls` array aaye to `image_url` (`[0]`) aur `options` (`image_urls`, jab `type === 'image'` ya `!type`) me map karta hai.
   > **Backend Merge Note:** Agar friend ne DB me alag `image_urls JSONB` column add kiya ho, tab bhi `CommunityFeed.jsx` ka `getPostImages(post)` pehle `post.image_urls` aur phir `post.options` check karta hai — dono cases me kaam karega.
3. **`src/components/community/CreatePostModal.jsx`**
   - **Constant & Imports (`L8-L11`):** `ChevronLeft`, `ChevronRight` imported; `MAX_CAROUSEL_IMAGES = 10`.
   - **State & Refs (`L26-L36, L50`):** `imageUrlsRef` (stale closure aur updater side-effect avoid karne ke liye), `activePreviewIdx`, `previewTouchStartX`.
   - **Handlers (`L81-L155`):**
     - `handleMainImageUpload`: max 10 photos enforce karta hai (`MAX_CAROUSEL_IMAGES`), existing `compressImageForChat` + `uploadFileToAWS` + `mainUploads` progress bars preserve rakhta hai, `Promise.all` ke `results` se photos ko **exact selection order** me append karta hai, aur failed upload par empty state ko `'text'` par reset karta hai.
     - `moveImage(fromIdx, toIdx)`: selected photo ko left/right reorder karne ke liye (`L132`).
     - `removeImageAt(idx)`: remove hone par `activePreviewIdx` ko safely adjust karta hai (`L143`).
   - **Submit Payload (`L226-L250`) & Button (`L650`):**
     - `resolvedType = postType === 'image' && imageUrls.length === 0 ? 'text' : postType`
     - `if (resolvedType === 'image') { postData.image_url = imageUrls[0] || ''; postData.options = imageUrls; }`
     - Submit disabled check: `(postType === 'image' ? imageUrls.length === 0 && !text.trim() : postType === 'text' ? !text.trim() : false)`.
   - **Modal Preview UI (`L348-L512`):**
     - Large preview box (`h-56 sm:h-64 rounded-xl bg-black border border-white/10`) with touch swipe (`previewTouchStartX`, threshold `40px`), top-left delete button, top-right `{idx+1}/{length}` badge, left/right chevron buttons, aur bottom `#F35F03` dots.
     - Bottom horizontal thumbnail strip (`no-scrollbar`) me index badge (`1, 2...`), quick delete `X`, active photo par left/right reorder arrows (`moveImage`), existing `mainUploads` progress slots, `+` (`count/10`) uploader tile, aur multi-photo tip text.
4. **`src/components/community/CommunityFeed.jsx`**
   - **Imports (`L8`):** `ChevronLeft`, `ChevronRight`, `Copy` added.
   - **`getPostImages(post)` (`L218-L244`):** Image array resolve karta hai `post.image_urls`, `post.options` (non-poll/non-quiz), JSON array string in `post.image_url`, ya single `post.image_url` se.
   - **`PostImageCarousel({ images, onImageClick })` (`L246-L323`):**
     - Horizontal native scroll-snap (`flex overflow-x-auto snap-x snap-mandatory scroll-smooth overscroll-x-contain no-scrollbar`), har slide par `w-full min-w-full shrink-0 snap-center snap-always`, image height `h-[340px] sm:h-[430px] object-cover`, `draggable={false}`.
     - Top-right `{activeIndex + 1}/{images.length}` translucent pill.
     - Desktop hover left/right chevron buttons (`hidden sm:flex ... group-hover:opacity-100`).
     - Image ke niche clickable Instagram pagination dots (`w-2 h-2 bg-[#F35F03]` active, `w-1.5 h-1.5 bg-zinc-600` inactive).
   - **Feed Usage (`L1363`, `L1554-L1561`) & Report Evidence (`L864-L869`):**
     - `postImages = getPostImages(post)`.
     - Single image (`length === 1`) normal view; `postImages.length >= 2` par `PostImageCarousel` render hota hai (click par `setFullscreenImage({ urls: postImages, index: idx })`).
   - **Fullscreen Image Viewer (`L401`, `L475-L489`, `L1659-L1732`):**
     - `fullscreenTouchStartX` touch swipe (`delta > 45px` prev, `delta < -45px` next).
     - `useEffect` keyboard listener: `ArrowRight`, `ArrowLeft`, `Escape`.
     - Top bar me `{index + 1} / {urls.length}` badge + bottom clickable `#F35F03` dots.

### Do Not Miss During Merge
- `PostImageCarousel` par `overscroll-x-contain` aur slide par `w-full min-w-full shrink-0 snap-center snap-always` zaroor rakhein (`touch-pan-x` mat lagana warna mobile vertical feed scroll ruk sakta hai).
- `src/api/entities.js` me sirf **ek hi** `else if (table === 'community_posts')` block `create()` (`L528`) aur `update()` (`L743`) me hona chahiye; duplicate block hone par quiz `is_correct` ya column filtering skip ho jayega.
- `CreatePostModal` me naye code ka `compressImageForChat` aur `mainUploads` progress bar logic preserved hai — merge karte waqt use delete mat karna.

---

## Future Changes Template (Copy for Next Edits)

```markdown
## Change #N — <Short Title> (<YYYY-MM-DD>)
- **Files Modified:** `path/to/file.jsx`
- **What Changed (UI & Behavior):** ...
- **Exact Lines / Symbols:** ...
- **Do Not Miss During Merge:** ...
```
