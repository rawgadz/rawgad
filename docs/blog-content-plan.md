# Rawgadz blog content plan (organic SEO)

Started: 2026-12-04. Cadence: one new post every other day (Dhaka time).
Language: English body (matches existing posts) + a short Bangla FAQ at the end of each post.
Each post: 1,000–1,600 words, real facts only (cite nothing we can't verify), 2–4 internal links
to product pages + 1–2 links to other blog posts, hero image 16:9 with alt text.

Why informational posts: "price in Bangladesh" searches are dominated by big shops (Star Tech,
Techland, BDShop, Daraz). We win with how-to / guide searches, then link readers to products.

## Status legend
- [x] published (date, slug)
- [ ] next up (top of the open list is written next)

## Queue

### Published
- [x] 2026-10-17 the-ultimate-guide-to-steering-wheel-covers-2026-edition
- [x] 2026-10-17 best-steering-wheel-covers-for-2026-toyota-allion-premio-corolla-and-corolla-cross-in-bangladesh
- [x] 2026-10-17 top-10-aesthetic-steering-wheel-covers-for-car-interiors
- [x] 2026-12-04 car-tyre-pressure-guide-bangladesh (tyre inflator, jack)
- [x] 2026-12-04 genuine-leather-vs-pu-leather (YouTube Truth About Leather Part 1+2; steering covers)
- [x] 2026-12-04 history-of-the-wheel (YouTube History of the Wheel; diecast cars)
- [x] 2026-12-06 how-to-jump-start-a-car-safely (jump starter, jack combo)
- [x] 2026-12-08 how-to-change-a-flat-tyre (YouTube modern wrench video; jack combo, modern jack wrench, jump starter/inflator)
- [x] 2026-12-10 seat-belt-history-and-safety (YouTube seatbelt story video; seat organizer, neck/lumbar pillow set, jump starter/inflator)
- [x] 2026-12-12 road-trip-checklist-from-dhaka (jump starter/inflator, neck/lumbar pillow set, seat organizer, PVC floor mat)
- [x] 2026-12-14 diecast-car-collecting-guide-bangladesh (diecast-alloy-cars, Rolls-Royce Phantom, 1970 Dodge Charger, M3 GTR E46 showpieces)
- [x] 2026-12-14 how-to-loosen-stuck-wheel-nuts (YouTube stuck wheel nut / SS pipe trick video; modern jack wrench, jack combo, jump starter/inflator; extra post)
- [x] 2026-12-18 how-the-first-car-worked-benz-patent-motorwagen (YouTube Episode 02 first car / Benz Patent-Motorwagen video; diecast-alloy-cars, 1:24 Supra A80, 1:32 1970 Dodge Charger R/T, /car-steering-cover; history-of-the-wheel now links to it)
- [x] 2026-12-20 mercedes-benz-history (YouTube Mercedes-Benz hidden history video PLVDbSG0mEQ; diecast-alloy-cars, 1:24 Supra A80, German style leather steering cover, /car-steering-cover; Benz Motorwagen post now links to it)
- [x] 2026-12-22 skid-vs-slip-tyre-grip-wet-roads (YouTube Skid vs Slip video B5UdfbyqUf4; jump starter/inflator, jack combo, PVC floor mat; links tyre pressure, flat tyre, road trip posts)
- [x] 2026-12-25 car-emergency-kit-checklist (PILLAR roadside; jump starter/inflator, jack combo, modern jack wrench, AC vent brush; road-trip post now links to it)

### Open (write in this order)

Every post sets `cluster:` in its frontmatter (roadside, steering, interior, car-history, diecast, guides; defined in
build/blog-clusters.js) and the cluster's main guide also sets `pillar: true`. The build then:
- groups /blog into one section per cluster (pillar first), server-rendered so Google sees every link;
- adds "More in <cluster>" (pillar + newest siblings), "Latest guides" and a shop button under every post;
- shows a breadcrumb Home › Blog › <cluster>.
When a new pillar is published, set `pillar: true` on it (only one per cluster).
New YouTube videos embedded in posts: add their name, description, uploadDate and duration to
build/youtube-videos.json so the post gets VideoObject schema (video results in Google).

Topical clusters: one cluster at a time so Google sees full topic coverage. Every post links to its
cluster pillar + 1–2 sibling posts + 2–4 products. Product pages automatically show a "Related Guides"
box listing every blog post that links to them, so each product link also builds a link back.
When a new pillar is published, also add a link to it from the older posts in that cluster.

#### Cluster 1: Roadside emergency & tyres (cluster: roadside) (products: jump starter/inflator, jack combo, modern jack wrench)
Pillar: car-emergency-kit-checklist (published 2026-12-25). Already in this cluster: tyre pressure, jump start, flat tyre,
stuck wheel nuts, road trip checklist.
- [ ] Which car jack do I need? 1.5 ton vs 2 ton vs 3 ton explained → jack combo
- [ ] Portable tyre inflator vs petrol pump air: is it worth buying? → inflator
- [ ] Spare tyre care: the tyre everyone forgets → inflator, jack
- [ ] Monsoon car care checklist for Bangladesh → floor mats, inflator
- [ ] Fuel saving tips for Bangladesh drivers (tyre pressure, AC, idling) → inflator

#### Cluster 2: Steering wheel covers (cluster: steering) (products: all steering covers)
Pillar: the-ultimate-guide-to-steering-wheel-covers-2026-edition (exists). Already in this cluster:
best covers for Allion/Premio/Corolla, top 10 aesthetic covers, genuine vs PU leather.
- [ ] Steering wheel cover size: how to measure your steering wheel → steering covers
- [ ] How to clean and care for a steering wheel cover → steering covers
- [ ] Hot steering wheel in summer: causes and fixes → steering covers
- [ ] Steering cover materials compared: Nappa, microfiber, suede, wood grain, carbon → steering covers

#### Cluster 3 (cluster: interior): Interior comfort, organisation & protection (products: floor mats, pillow set, seat organizer, bottle holder, dashboard mat, AC brush, AC strips, bumper protector, wheel top guard, door bowl handle film, crystals)
- [ ] PILLAR: Car interior accessories guide for Bangladesh: comfort, cleanliness and protection → mix
- [ ] Car floor mats: PVC vs rubber vs printed — which is best for Bangladesh rain and dust → both floor mats
- [ ] How to clean car AC vents and remove interior dust → AC vent brush, AC decoration strips
- [ ] Back pain on long drives: neck pillow & lumbar support guide → memory foam pillow set
- [ ] Car interior organisation ideas (seat organizer, bottle holder, dashboard mat) → those products
- [ ] How to protect your car bumper, doors and body from scratches in Dhaka traffic → bumper protector, wheel top guard, door bowl handle film
- [ ] Dashboard phone holder: safe placement and driving tips → dashboard mat
- [ ] Car interior decoration ideas that stay tasteful (crystals, strips, covers) → crystals, AC strips
- [ ] Family car (Noah, Hiace, Voxy) comfort & organisation guide → seat bags, pillow, floor mat

#### Cluster 4a: Car history (cluster: car-history; pillar: history-of-the-wheel)
Already in this cluster: first car (Benz Motorwagen), Mercedes-Benz history, seat belt history. Fed by the YouTube history series.
- [ ] Toyota history: from looms to the world's biggest car maker → diecast Supra, steering covers (Toyota logo)
- [ ] How ABS and ESC work (ties into Skid vs Slip video) → jump starter/inflator

#### Cluster 4: Die-cast model cars (cluster: diecast) (products: 1:24 diecast cars, Supra A80, Skyline R34, 1:32 Charger R/T, Rolls-Royce Phantom, 1970 Dodge Charger, M3 GTR E46)
Pillar: diecast-car-collecting-guide-bangladesh (exists). Already in this cluster: history of the wheel.
- [ ] Diecast scale guide: 1:18 vs 1:24 vs 1:32 vs 1:64 → 1:24 and 1:32 models
- [ ] Toyota Supra A80: why the 90s icon is still loved (diecast tie-in) → Supra A80 model
- [ ] Nissan Skyline GT-R R34: the story behind "Godzilla" (diecast tie-in) → Skyline R34 model
- [ ] 1970 Dodge Charger: why it's the most famous muscle car (diecast tie-in) → both Charger models
- [ ] Rolls-Royce Phantom: the story behind the icon (diecast tie-in) → Rolls-Royce model
- [ ] BMW M3 GTR E46: the race car that became a legend (diecast tie-in) → M3 GTR model

#### Cross-cluster hub posts (cluster: guides) (link into several clusters)
- [ ] Gift ideas for car lovers in Bangladesh → diecast, steering covers, pillow set, crystals
- [ ] First 10 accessories to buy for a new or reconditioned car in Bangladesh → mix
- [ ] Toyota Axio / Premio / Allion owner's accessory guide → mix

## Video tie-ins
When the owner publishes a new YouTube video (youtube.com/@rawgadz), write a companion blog post that embeds it
(YouTube link alone on its own line). History of the Wheel Episode 02 (first practical automobile, video L-1ocVFhyDg) is published with its companion post how-the-first-car-worked-benz-patent-motorwagen (2026-12-18). Mercedes-Benz history video (PLVDbSG0mEQ) → mercedes-benz-history (2026-12-20).
"Skid vs Slip" video (B5UdfbyqUf4) → skid-vs-slip-tyre-grip-wet-roads (2026-12-22).

## Ideas backlog (add new products here as they arrive)
- EV basics in Bangladesh (when cars section goes live)
- Gadget posts when gadgets tab gets real products

## Hero image pending
Posts published with a fallback product photo because Cloudinary could not be opened. The scheduled run replaces these first (STEP H).
- [x] how-the-first-car-worked-benz-patent-motorwagen (fixed 2026-12-20)
- [ ] car-emergency-kit-checklist (Unsplash photo-1623048793098-1f9638de7c49 chosen)
