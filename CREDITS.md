# Image sources
Pixabay Content License (pixabay.com/service/terms/ §5): commercial and non-commercial use, modification allowed, no attribution required. Logged here as the record of where each image came from (Pixabay does not warrant uploaders' rights). Each page checked on the date shown: a photo (camera listed), not marked AI-generated, "Free for use under the Pixabay Content License", no brand or logo in the frame.

## Dish photos (checked Oct 22, 2026; all 16:10; the food itself is never edited)
- dish-burritos-*.webp — https://pixabay.com/photos/burrito-gratin-nachos-gratin-food-1564295/ — white background padded to 16:10; yellow-green tones warmed slightly
- dish-curry-*.webp — https://pixabay.com/photos/curry-food-dish-meal-cuisine-7249247/ — cropped to 16:10
- dish-tacos-*.webp — https://pixabay.com/photos/taco-mexican-beef-food-1018962/ — cropped to 16:10
- dish-fried-rice-*.webp — https://pixabay.com/photos/fried-rice-food-asian-dish-cuisine-6297407/ — cropped to 16:10

## Staples (checked Oct 22, 2026)
- onion — https://pixabay.com/photos/onion-roots-vegetable-shallots-1238338/
- bell-pepper — https://pixabay.com/photos/pepper-pepper-california-red-2918629/
- tomato — https://pixabay.com/photos/vegetable-red-tomato-371919/
- lime — https://pixabay.com/photos/lime-lemon-fruit-food-slice-green-5406024/
- Own photos (Umyt, Oct 22, 2026, his kitchen): potato, tortilla, rice, cheese

Sizes: *-720.webp for the app mock. The reserve page shows none of them.

## The site's own pictures (SITE-04, Nov 26, 2026; none from Pixabay)
- icon-v2-*.webp — the logo: the app's own icon, parakeet-app's docs/ui-84-icons/icon.png (1024 × 1024, the bird's head on a sky that fades, light at the top and deep at the bottom), made small by scripts/make-site-images.sh at 28, 30 and 34 px, each at 1x, 2x and 3x (28, 56, 84, 30, 60, 90, 34, 68 and 102 px); square in the file, its corners rounded by the page's CSS at 22.37%
- screen-*-v2-*.webp — the phone's six screens (the nights question, the budget question, the week, the list, the total card, and a list row priced “yours” with its price box open), 420 and 640 wide: the app's own screens in January's version (SITE-33), taken live in the development build on the iOS simulator on Dec 30, 2026, and the two questions on Jan 1, 2027 (Walmart at 75201, 2 people, a $60 budget, five nights, $57.62; 9:41, full bars), 1179 × 2556 PNGs in parakeet-app's docs/store/captures-january/ on its branch january, made into stills by scripts/make-site-images.sh stills … v2. Two dinners are in view: Mediterranean Lemon Chicken and Potatoes with Potatoes USA's own photo, and Dinner Tonight's Skillet Lasagna with our drawing; no recipe's source line in any of them
- The hand with the pack, inline in the home from data/hand.svg (no picture file) — SITE-31: drawn in code by the design session for the card about milk (DESIGN.md §7), copied from parakeet-app's docs/SITE-31-THE-HAND-OFF.md by scripts/more-questions-words.mjs; no brand on the pack, and nothing in it from another source
- iphone-bezel-v1.webp — Apple's iPhone product bezel from developer.apple.com/design/resources, its 672 × 1371 PNG converted losslessly (not by the script); used whole and straight, never cropped, faded, shadowed or overlapped (DESIGN.md §7)
- The wordmark, inline in the pages (no file) — parakeet-app's assets/brand/wordmark-parakeet.svg: “Parakeet” in Outfit Bold, outlined (SIL Open Font License 1.1, Copyright 2021 The Outfit Project Authors), its fill as currentColor
- share-1200x630.png — the link-preview picture (SITE-15, Umyt's yes Dec 18, 2026): drawn by the design session against DESIGN.md (cream, a white tile with the wordmark and the headline “What’s for dinner this week?” in Outfit Bold, a sky tile with the whole white bird), 1200 × 630 PNG with an sRGB tag, 20,248 bytes, copied byte for byte from parakeet-app's docs/site-15/parakeet-share-1200x630.png; named by every page's og:image and twitter:image but the free weeks', shown only where a shared link is previewed, never on the pages
- share-*-*.png — the link-preview pictures of /weeks and of each week under it (SITE-25): drawn by scripts/make-pictures.mjs from data/weeks.json, in the look of the site's own above it: the page's title and the first of its list in Outfit (SIL Open Font License 1.1, the dev package @fontsource/outfit), the wordmark and the whole white bird; 1200 × 630 PNG; shown only where a shared link is previewed, never on the pages
- share-lent-tall-*.png — the Lent page's second link-preview picture (SITE-29), a tall one, in the look of the ones above: its title and two sentences in Outfit (SIL Open Font License 1.1), four of the app's own dinner drawings and the white bird; 1000 × 1500 PNG, 214,611 bytes, copied byte for byte from parakeet-app's docs/pins/lent-1-the-fridays.png; named by that page's second og:image and its pin:media, never on the page
