/** Approved new-drop catalog. Photos live in public/inventory/new-drop/. */

import { HOLLOW_TIPS_TIERS } from '../lib/tier-pricing.js';

const pending = 'Lab results pending';

function flower(name, price, batch, file, tone, note) {
  return {
    name,
    type: 'Premium Flower · 1lb',
    price: `$${price.toLocaleString('en-US')}.00`,
    thc: pending,
    tone,
    batch,
    categories: ['flower', 'pounds'],
    img: `/inventory/new-drop/${file}`,
    newDrop: true,
    note: note || 'Sold by the pound (1 lb). Farm Bill compliant hemp flower.',
  };
}

/** Dual-flavor pairs readable on the ENVY Splitz boxes. */
const envySplitzFlavors = [
  { id: 'sunset-fritter-rainbow-burst', label: 'Sunset Fritter / Rainbow Burst (Hybrid)' },
  { id: 'watermelon-zkittles-straw-nectar', label: 'Watermelon Zkittles / Straw Nectar (Indica)' },
  { id: 'grape-gas-peach-crescendo', label: 'Grape Gas / Peach Crescendo (Hybrid / Indica)' },
];

/** Add a row when another Sherb x Doja flavor is confirmed on the box. */
const sherbDojaFlavors = [
  { id: 'zoap-sour-x-kalimotas', label: 'Zoap Sour x Kalimotas' },
];

/** Maison O Caçapo super small batch. Flat $525 per zip. Light is printed on the lid. */
function mocZip(name, batch, file, tone, light) {
  const grown = light === 'LED'
    ? 'Grown in Synganic Coco under LED.'
    : 'Grown in Synganic Coco under mixed spectrum.';
  return {
    name: `${name} · Zip`,
    type: `Maison O Caçapo · Zip (28g) · ${light}`,
    price: '$525.00',
    thc: pending,
    tone,
    batch,
    categories: ['flower', 'small-sizes'],
    img: `/inventory/new-drop/${file}`,
    newDrop: true,
    mocDrop: true,
    note: `Super small batch. ${grown} Herbe de Luxe, Paris Fornia. Lab results pending.`,
  };
}

export const mocDropProducts = [
  mocZip('Blue Zushi', 'B420-2026-MOC01', 'moc-blue-zushi.jpg', 'yellow', 'Mixed Spectrum'),
  mocZip('Mandarin Z', 'B420-2026-MOC02', 'moc-mandarin-z.jpg', 'red', 'LED'),
  mocZip('Piña x Zkittlez', 'B420-2026-MOC03', 'moc-pina-x-zkittlez.jpg', 'yellow', 'LED'),
  mocZip('Sour Kush x OG Kush', 'B420-2026-MOC04', 'moc-sour-kush-og.jpg', 'black', 'Mixed Spectrum'),
  mocZip('Bacio x Lemon Up', 'B420-2026-MOC05', 'moc-bacio-lemon-up.jpg', 'yellow', 'Mixed Spectrum'),
  mocZip('Sunset Sherbert BX2 x Permanent Marker', 'B420-2026-MOC06', 'moc-sunset-sherbert-pm.jpg', 'red', 'LED'),
];

/** Literal paths so scripts/optimize-inventory.mjs can see them (it does not read template strings). */
export const mocDropMedia = [
  { img: '/inventory/new-drop/moc-group.jpg' },
  { img: '/inventory/new-drop/moc-in-jar.jpg' },
  { img: '/inventory/new-drop/moc-blue-zushi.jpg' },
  { img: '/inventory/new-drop/moc-mandarin-z.jpg' },
  { img: '/inventory/new-drop/moc-pina-x-zkittlez.jpg' },
  { img: '/inventory/new-drop/moc-sour-kush-og.jpg' },
  { img: '/inventory/new-drop/moc-bacio-lemon-up.jpg' },
  { img: '/inventory/new-drop/moc-sunset-sherbert-pm.jpg' },
];

export const mocDropHero = '/inventory/new-drop/moc-group.jpg';
export const mocInJarPoster = '/inventory/new-drop/moc-in-jar.jpg';
export const mocInJarVideo = '/media/moc-in-jar.mp4';

/** Half-ounce jar and advertised zip (two jars). Cart charges jarPrice only. */
export const GP_JAR_PRICE = 140;
export const GP_ZIP_PRICE = 275;
export const GP_PRICE_LABEL = `$${GP_JAR_PRICE} per half-ounce jar, $${GP_ZIP_PRICE} a zip`;

/**
 * Growing Pains, Michigan. Each jar is a half ounce (14g). Type left blank.
 * The zip price is shown on the page. It is not a cart tier: checkout charges
 * price × qty, and three jars at $415 is not a cent-accurate unit price.
 */
function gpZip(name, batch, file, tone) {
  return {
    name: `${name} · Zip`,
    type: 'Growing Pains · Michigan · Half ounce (14g)',
    price: GP_PRICE_LABEL,
    jarPrice: GP_JAR_PRICE,
    thc: pending,
    tone,
    batch,
    categories: ['flower', 'small-sizes'],
    img: `/inventory/new-drop/${file}`,
    newDrop: true,
    gpDrop: true,
    leaveTypeBlank: true,
    note: 'Each jar is a half ounce (14g). Multi-zip discounts available, message us',
  };
}

export const gpDropProducts = [
  gpZip('Banana Taffy', 'B420-2026-GP01', 'gp-banana-taffy.jpg', 'yellow'),
  gpZip('Mystery flavor', 'B420-2026-GP02', 'gp-mystery-flavor.jpg', 'red'),
  gpZip('Burnout OG', 'B420-2026-GP03', 'gp-burnout-og.jpg', 'yellow'),
  gpZip('Honey Banana', 'B420-2026-GP04', 'gp-honey-banana.jpg', 'red'),
  gpZip('Los Muertos', 'B420-2026-GP05', 'gp-los-muertos.jpg', 'yellow'),
  gpZip('Petrol', 'B420-2026-GP06', 'gp-petrol.jpg', 'red'),
  gpZip('Pink Pearls', 'B420-2026-GP07', 'gp-pink-pearls.jpg', 'yellow'),
  gpZip('Zangria', 'B420-2026-GP08', 'gp-zangria.jpg', 'red'),
];

/** Literal paths so scripts/optimize-inventory.mjs can see them (it does not read template strings). */
export const gpDropMedia = [
  { img: '/inventory/new-drop/gp-group.jpg' },
  { img: '/inventory/new-drop/gp-banana-taffy.jpg' },
  { img: '/inventory/new-drop/gp-mystery-flavor.jpg' },
  { img: '/inventory/new-drop/gp-burnout-og.jpg' },
  { img: '/inventory/new-drop/gp-honey-banana.jpg' },
  { img: '/inventory/new-drop/gp-los-muertos.jpg' },
  { img: '/inventory/new-drop/gp-petrol.jpg' },
  { img: '/inventory/new-drop/gp-pink-pearls.jpg' },
  { img: '/inventory/new-drop/gp-zangria.jpg' },
];

export const gpDropHero = '/inventory/new-drop/gp-group.jpg';

/** Add a row when another Muha Meds All-In-One flavor is confirmed on the box. */
const muhaAllInOneFlavors = [
  { id: 'arctic-blueberry', label: 'Arctic Blueberry (Hybrid)' },
  { id: 'horchata', label: 'Horchata (Indica)' },
];

const hollowTipCartFlavors = [
  { id: 'permanent-punch', label: 'Permanent Punch (Hybrid)' },
  { id: 'cherry-zoap', label: 'Cherry Zoap (Hybrid)' },
  { id: 'cereal-silk', label: 'Cereal Silk (Hybrid)' },
  { id: 'wtj-whip-the-jelly', label: 'W.T.J?! Whip the Jelly (Hybrid)' },
  { id: 'zangria-splash', label: 'Zangria Splash (Sativa Dom Hybrid)' },
  { id: 'bubba-kush', label: 'Bubba Kush (Indica)' },
  { id: 'gas-face-og', label: 'Gas Face OG (Indica)' },
  { id: 'kush-mintz', label: 'Kush Mintz (Indica)' },
  { id: 'biscotti-drip', label: 'Biscotti Drip (Hybrid)' },
  { id: 'gastro-pop', label: 'Gastro Pop (Sativa Dom Hybrid)' },
  { id: 'zour-diesel', label: 'Zour Diesel (Sativa)' },
  { id: 'hy-c', label: 'Hy-C (Sativa)' },
  { id: 'pineapple-express', label: 'Pineapple Express (Sativa)' },
  { id: 'lemonz-og', label: 'Lemonz OG (Hybrid)' },
  { id: 'fruitiez', label: 'Fruitiez (Sativa Dom Hybrid)' },
  { id: 'apple-fritter', label: 'Apple Fritter (Indica Dom Hybrid)' },
  { id: 'bubblegum-sherb', label: 'Bubblegum Sherb (Indica Dom Hybrid)' },
  { id: 'candy-float', label: 'Candy Float (Indica Dom Hybrid)' },
  { id: 'blue-z', label: 'Blue Z (Indica Dom Hybrid)' },
  { id: 'jungle-juice', label: 'Jungle Juice (Sativa Dom Hybrid)' },
];

export const newDropProducts = [
  ...mocDropProducts,
  ...gpDropProducts,
  flower(
    'Toad Venom / Frog Poison',
    925,
    'B420-2026-TOAD-VENOM-LB',
    'toad-venom.jpg',
    'yellow',
    'Sold by the pound (1 lb). Multiples: $800–850 per lb. Farm Bill compliant hemp flower.',
  ),
  flower(
    'Candy Light',
    650,
    'B420-2026-CANDY-LIGHT-LB',
    'candy-light.jpg',
    'red',
    'Sold by the pound (1 lb). Multiples: $550–600 per lb. Farm Bill compliant hemp flower.',
  ),
  {
    name: 'Hollow Tip Carts: 20 Strain Box',
    type: 'Disposable · 20 strains',
    price: '$20.00',
    thc: pending,
    tone: 'yellow',
    batch: 'B420-2026-HOLLOW-TIP-20',
    categories: ['carts'],
    img: '/inventory/new-drop/hollow-tip-carts.jpg',
    newDrop: true,
    note: '20 strains from the display box. Mix flavors and they all count toward the same quantity break.',
    flavors: hollowTipCartFlavors,
    tiers: HOLLOW_TIPS_TIERS,
  },

  {
    name: 'ENVY Splitz 2g Disposable',
    type: 'Splitz Dual Flavor Disposable · Liquid Diamonds · 2.0g',
    price: '$20.00',
    thc: pending,
    tone: 'yellow',
    batch: 'B420-2026-ENVY-SPLITZ',
    categories: ['carts'],
    img: '/inventory/new-drop/envy-splitz-2g.jpg',
    newDrop: true,
    note: 'Dual-flavor 2g liquid diamonds disposable. Mix flavors and they all count toward the same quantity break.',
    flavors: envySplitzFlavors,
    tiers: HOLLOW_TIPS_TIERS,
    gallery: [
      { src: '/inventory/new-drop/envy-splitz-2g.jpg', alt: 'ENVY Splitz 2g box' },
      { src: '/inventory/new-drop/envy-splitz-device.jpg', alt: 'ENVY Splitz dual-chamber device' },
      { src: '/inventory/new-drop/envy-splitz-flavors.jpg', alt: 'ENVY Splitz flavor boxes' },
    ],
  },
  {
    name: 'CryBaby Trios',
    type: 'Trios 3-in-1 Disposable · Live Resin Liquid Diamonds · 3g',
    price: '$20.00',
    thc: pending,
    tone: 'red',
    batch: 'B420-2026-CRYBABY-TRIOS',
    categories: ['carts'],
    img: '/inventory/new-drop/crybaby-trios.jpg',
    newDrop: true,
    note: '3-in-1 live resin liquid diamonds disposable, 3g. 60 strains available. Mixed units share the same quantity break.',
    flavors: [{ id: 'standard', label: 'Standard' }],
    tiers: HOLLOW_TIPS_TIERS,
  },
  {
    name: 'Sherb x Doja Live Resin Vape',
    type: 'Quattro quad-coil dual chamber · 2.0g',
    price: '$45.00',
    thc: pending,
    tone: 'black',
    batch: 'B420-2026-SHERB-DOJA',
    categories: ['carts'],
    img: '/inventory/new-drop/sherb-x-doja-live-resin-vape.jpg',
    newDrop: true,
    note: 'Flat $45 each. Flavor printed on the box. Quantity does not change the unit price.',
    flavors: sherbDojaFlavors,
    tiers: [
      { max: null, price: 45 },
    ],
  },
  {
    name: 'Muha Meds All-In-One',
    type: 'All-In-One · 2000mg · 0.071 oz',
    price: '$20.00',
    thc: pending,
    tone: 'yellow',
    batch: 'B420-2026-MUHA-AIO',
    categories: ['carts'],
    img: '/inventory/new-drop/muha-meds-all-in-one.jpg',
    newDrop: true,
    note: 'All-in-one device. Mix flavors and they all count toward the same quantity break.',
    flavors: muhaAllInOneFlavors,
    tiers: HOLLOW_TIPS_TIERS,
  },
  {
    name: 'Whole Melts Phase 6 V2',
    type: 'WM Extracts Dual Chamber Disposable Vaporizer',
    price: '$20.00',
    thc: pending,
    tone: 'yellow',
    batch: 'B420-2026-WM-P6V2',
    categories: ['carts'],
    img: '/inventory/new-drop/whole-melts-phase6-v2.jpg',
    newDrop: true,
    note: 'Dual chamber disposable. Mix flavors and they all count toward the same quantity break.',
    flavors: [
      { id: 'wifi-og', label: 'Wifi OG' },
      { id: 'sugar-plumz', label: 'Sugar Plumz' },
      { id: 'pillow-talk', label: 'Pillow Talk' },
      { id: 'kandy-krush', label: 'Kandy Krush' },
      { id: 'purple-push-pop', label: 'Purple Push Pop' },
      { id: 'gotti', label: 'Gotti' },
      { id: 'pineapple-fumez', label: 'Pineapple Fumez' },
      { id: 'pink-lemonade', label: 'Pink Lemonade' },
      { id: 'zushi-og', label: 'Zushi OG' },
      { id: 'guava-mintz', label: 'Guava Mintz' },
      { id: 'peach-wedding', label: 'Peach Wedding' },
      { id: 'tropicana-berry', label: 'Tropicana Berry' },
    ],
    tiers: HOLLOW_TIPS_TIERS,
  },
  {
    name: 'Devour 1500mg Edible Gummies',
    type: 'Edible Gummies · 10 pcs · 150mg per pc · 1500mg',
    price: '$20.00',
    thc: pending,
    tone: 'yellow',
    batch: 'B420-2026-DEVOUR-1500',
    categories: ['edibles'],
    img: '/inventory/new-drop/devour-1500mg-gummies.jpg',
    newDrop: true,
    note: 'Mix flavors and they all count toward the same quantity break.',
    flavors: [
      { id: 'sour-rings-green-apple', label: 'Sour Rings · Green Apple' },
      { id: 'sour-rings-peach', label: 'Sour Rings · Peach' },
      { id: 'sour-rings-pink-lemonade', label: 'Sour Rings · Pink Lemonade' },
      { id: 'sour-rings-watermelon', label: 'Sour Rings · Watermelon' },
      { id: 'watermelon-slices', label: 'Watermelon Slices' },
      { id: 'sour-kids', label: 'Sour Kids' },
      { id: 'high-crawlers', label: 'High Crawlers' },
    ],
    tiers: [
      { max: 9, price: 20 },
      { max: 49, price: 18 },
      { max: 99, price: 16.5 },
      { max: null, price: 15 },
    ],
  },
  {
    name: 'Devour 1500mg Sour Strips (Wanted Sour Lassos)',
    type: 'Wanted Sour Lassos · 1500mg',
    price: '$20.00',
    thc: pending,
    tone: 'red',
    batch: 'B420-2026-DEVOUR-STRIPS',
    categories: ['edibles'],
    img: '/inventory/new-drop/devour-1500mg-sour-lassos.jpg',
    newDrop: true,
    note: 'Flavors printed on the Wanted Sour Lassos packs. Mixed flavors share the same quantity break.',
    flavors: [
      { id: 'strawberry', label: 'Strawberry' },
      { id: 'watermelon', label: 'Watermelon' },
      { id: 'blueberry', label: 'Blueberry' },
      { id: 'rainbow', label: 'Rainbow' },
    ],
    tiers: [
      { max: 9, price: 20 },
      { max: 49, price: 18 },
      { max: 99, price: 16.5 },
      { max: null, price: 15 },
    ],
  },
  {
    name: 'Devour 500mg Nano Infused Gummies',
    type: 'Nano Infused Gummies · 500mg · jar',
    price: '$25.00',
    thc: pending,
    tone: 'yellow',
    batch: 'B420-2026-DEVOUR-NANO500',
    categories: ['edibles'],
    img: '/inventory/new-drop/devour-500mg-nano-gummies.jpg',
    newDrop: true,
    note: 'Flavors: Peach, Blue Razz, Strawberry, and Mango. Mix flavors and they all count toward the same quantity break.',
    flavors: [
      { id: 'peach', label: 'Peach' },
      { id: 'blue-razz', label: 'Blue Razz' },
      { id: 'strawberry', label: 'Strawberry' },
      { id: 'mango', label: 'Mango' },
    ],
    tiers: [
      { max: 9, price: 25 },
      { max: 49, price: 20 },
      { max: 99, price: 17.5 },
      { max: null, price: 16 },
    ],
  },
  flower('Pink Cherry Candy', 1300, 'B420-2026-PCC-LB', 'pink-cherry-candy-flower.jpg', 'red'),
  flower('Blue Zotz', 1300, 'B420-2026-BZ-LB', 'blue-zotz-flower.jpg', 'yellow'),
  flower('Blue Gobstopper', 1300, 'B420-2026-BGS-LB', 'blue-gobstopper-flower.jpg', 'black'),
  flower('Jolly Rancherz', 1300, 'B420-2026-JR-LB', 'jolly-rancherz-flower.jpg', 'red'),
  flower('Cherry Bombz', 1300, 'B420-2026-CB-LB', 'cherry-bombz-flower.jpg', 'yellow'),
  flower('Saint Lau Runtz', 1500, 'B420-2026-SLR-LB', 'saint-lau-runtz-flower.jpg', 'red'),
  {
    name: 'Juug 2g Pre-Rolls',
    type: '2g Pre-Roll · Glass tip',
    price: '$20.00',
    thc: pending,
    tone: 'red',
    batch: 'B420-2026-JUUG-2G',
    categories: ['prerolls'],
    img: '/inventory/new-drop/juug-2g-prerolls.jpg',
    newDrop: true,
    note: 'Rolled with a glass tip. Flavors: Blue Skittlez, OG (Indica), and Wedding Cookies. Mix flavors and they all count toward the same quantity break.',
    flavors: [
      { id: 'blue-skittlez', label: 'Blue Skittlez' },
      { id: 'og-indica', label: 'OG (Indica)' },
      { id: 'wedding-cookies', label: 'Wedding Cookies' },
    ],
    tiers: [
      { max: 9, price: 20 },
      { max: 49, price: 18 },
      { max: 99, price: 17 },
      { max: null, price: 15 },
    ],
  },
  {
    name: 'Heady Heads 1g Pre-Roll',
    type: '1g Pre-Roll · Strain specific',
    price: '$15.00',
    thc: pending,
    tone: 'yellow',
    batch: 'B420-2026-HEADY-1G',
    categories: ['prerolls'],
    img: '/inventory/new-drop/heady-heads-1g-preroll.jpg',
    newDrop: true,
    note: 'Single 1g pre-roll, strain specific. Choose Sativa, Indica, or Hybrid. Options share the same quantity break.',
    flavors: [
      { id: 'sativa', label: 'Sativa' },
      { id: 'indica', label: 'Indica' },
      { id: 'hybrid', label: 'Hybrid' },
    ],
    tiers: [
      { max: 9, price: 15 },
      { max: 49, price: 13.5 },
      { max: 99, price: 12 },
      { max: null, price: 10 },
    ],
  },
  flower('Slapz', 1300, 'B420-2026-SLAPZ-LB', 'slapz-flower.jpg', 'yellow'),
  {
    name: 'Premium Sugar',
    type: 'Hemp Concentrate · Sugar · 1lb',
    price: '$850.00',
    thc: pending,
    tone: 'yellow',
    batch: 'B420-2026-SUGAR-LB',
    categories: ['concentrates', 'pounds'],
    img: '/inventory/new-drop/premium-sugar-lb.jpg',
    newDrop: true,
    note: 'Sold by the pound (1 lb). Farm Bill compliant hemp concentrate.',
  },
  {
    name: 'Cat 1 & 2 Hemp Distillate · 1 Liter',
    type: 'Bulk oil · 1 Liter',
    price: '$750.00',
    thc: pending,
    tone: 'yellow',
    batch: 'B420-2026-DIST-CAT12',
    categories: ['concentrates'],
    img: '/inventory/new-drop/distillate-liter-3.jpg',
    newDrop: true,
    note: 'Sold by the liter. Farm Bill compliant hemp distillate.',
    gallery: [
      { src: '/inventory/new-drop/distillate-liter-3.jpg', alt: 'three stacked jars' },
      { src: '/inventory/new-drop/distillate-liter-1.jpg', alt: 'dark amber liter bottle' },
      { src: '/inventory/new-drop/distillate-liter-2.jpg', alt: 'lighter liter bottle' },
    ],
  },
  {
    name: 'Cat 2 Hemp Distillate · 1 Liter',
    type: 'Bulk oil · 1 Liter',
    price: '$850.00',
    thc: pending,
    tone: 'yellow',
    batch: 'B420-2026-DIST-CAT2',
    categories: ['concentrates'],
    img: '/inventory/new-drop/distillate-liter-1.jpg',
    newDrop: true,
    note: 'Sold by the liter. Farm Bill compliant hemp distillate.',
  },
  {
    name: 'Cat 3 Hemp Distillate · 1 Liter',
    type: 'Bulk oil · 1 Liter',
    price: '$1,000.00',
    thc: pending,
    tone: 'red',
    batch: 'B420-2026-DIST-CAT3',
    categories: ['concentrates'],
    img: '/inventory/new-drop/distillate-liter-2.jpg',
    newDrop: true,
    note: 'Sold by the liter. Farm Bill compliant hemp distillate.',
  },
];
