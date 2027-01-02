# Models

A studio line-up for digital fashion models, with an admin page for uploading them.

    npm install
    cp .env.example .env    # then fill it in
    npm run setup           # creates the tables, safe to repeat
    npm run build
    npm start

The site is at http://localhost:3114 and the admin page at http://localhost:3114/admin.
Online it is at https://www.adjiano.com.
Needs Node 22.18 or newer. Run `npm run build` after changing anything in `web/`.

- `npm run dev` restarts on changes, `npm test` runs the tests, `npm run check` checks types.
- Names, details and order are in Postgres on Supabase. Images are on Cloudinary. Nothing is kept on the server.
- `data/` is the old local copy from before the move to Supabase (December 2026). The site no longer reads it.

## How it's put together

- `web/engine.ts` is one animation loop that moves the line. React only hears when the active person changes.
- The site shows the uploaded images as they are. It only moves and scales them.
- `web/App.tsx` and `web/parts.tsx` are the interface (React and Motion).
- `web/Store.tsx` is the example store at `/store`. It appears once a product is in the store and someone on the site is wearing it.
- `web/load.ts` decides which pictures load first: a small one at once, then the sharp one, and whatever is on screen before the rest.
- `web/Feed.tsx` is the example social feed at `/feed`. The Feed tab in the admin makes posts of one picture or a carousel of up to ten (`posts.more` holds the ones after the cover), and holds the order, captions and likes of every post.
- `web/Lookbook.tsx` is the example style book at `/lookbook`, with numbered styles, one chapter for each group. The Lookbook tab in the admin sets the order and page sizes.
- `web/Welcome.tsx` is the page a private link opens (`/for/<code>`). Links are made under Links in the admin, which shows when they were opened.
- `web/Client.tsx` is a client's own page (`/client/<code>`): their flat lays, the finished pictures to approve or send back, and the downloads. Clients and jobs are under Clients in the admin, and `src/clients.ts` keeps them.
- `web/tell.tsx` holds the small hints on phones for which way a page moves.
- `web/Account.tsx` is where customers sign in (`/account`): they send products, follow each job, approve, download and write messages. Accounts, messages and new-password links are under Clients in the admin. No email service is needed.
- `web/Enquiry.tsx` is the "Send your product" form. What people send lands under Enquiries in the admin.
- Each product has switches for the store, the feed and the lookbook. The Store, Feed and Lookbook tabs are grids: press a picture to change it. One product window (`openItem` in `public/admin.js`) opens from all three. The tabs also hold each page's wording and can hide the page.
- `src/` is the server and `public/admin.*` the admin page.

## Images

Transparent PNG or WebP, one full-length figure, 1,800 px or taller. The site crops to the figure, so margins don't matter.

## Storage

- `DATABASE_URL` is Supabase's transaction pooler address. Tables are in the `site` schema, which Supabase's public web API doesn't expose.
- An upload goes from the browser straight to Cloudinary as a private original. The server then crops it, makes two sizes (700 and 1,800 px tall) and gives it to its model.
- A client's finished picture is public only as a smaller copy marked “Preview”. The clean copies and the original are private, and their signed addresses are only given out once the job is final.
- “Download all” is a ZIP that Cloudinary packs, at most 100 MB each, so big jobs come in parts.
- The `loose` table lists images no model uses: uploads on their way in, and deleted ones. `cloud.sweep()` removes them from Cloudinary.
- Cloudinary's free plan takes files up to 10 MB.

## Hosting

The site is ready for Vercel. `vercel.json` holds its settings: it runs in Dublin, next to the database, and opens the site once a day so Supabase doesn't pause it.

1. Sign in to Vercel with the GitHub account that owns this repository, then choose Add New, Project, and import it.
2. Under Environment Variables, add `ADMIN_PASSWORD`, `DATABASE_URL` and `CLOUDINARY_URL` with the values from `.env`. Leave `PORT` out. Set `PUBLIC_URL` once the site has its own web address.
3. Press Deploy. The first deployment is public straight away, and each later push to `main` updates the site.

The computer and Vercel share one database, so a change made in either admin shows on both.
