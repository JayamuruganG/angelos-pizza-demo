export const categories = [
  { id: 'slices', label: 'Pizza by the slice', short: 'By the slice' },
  { id: 'roman', label: '12″ Roman-style pizzas', short: '12″ Roman pizzas' },
  { id: 'pies', label: 'Full pies', short: 'Full pies' },
  { id: 'dips', label: 'Dips', short: 'Dips' },
  { id: 'sweets', label: 'Sweets', short: 'Sweets' },
  { id: 'drinks', label: 'Drinks', short: 'Drinks' },
];

export const statuses = {
  new: 'Order received',
  accepted: 'Accepted',
  preparing: 'Preparing',
  ready: 'Ready for collection',
  completed: 'Collected',
  rejected: 'Declined',
};

export const transitions = {
  new: ['accepted', 'rejected'],
  accepted: ['preparing'],
  preparing: ['ready'],
  ready: ['completed'],
  completed: [],
  rejected: [],
};

export const pickupBranch = { id: 'phoenix', name: 'Phoenix Yard Market', address: '39 O’Connell Street, Waterford, X91 CDC7, Ireland', collectionEnabled: true, leadMinutes: 20, hours: {}, terminal: 'DX-PHOENIX-01' };

export const trackingBranches = [
  pickupBranch,
  { id: 'ardkeen', name: 'Ardkeen Shopping Centre', address: 'Dunmore Road, Waterford, X91 HP9W, Ireland', collectionEnabled: true, leadMinutes: 20, hours: {}, terminal: 'DX-ARDKEEN-01' },
];

const pizzaPhoto = (slug) => `angelos-pizza-${slug}-september-2026`;
const slices = [
  ['margherita', 'Margherita', 490, 3400, [1, 7]],
  ['marinara', 'Marinara', 450, 3000, [1]],
  ['marinara-7', 'Marinara (1, 7)', 500, 3200, [1, 7], 'marinara'],
  ['pepperoni', 'Pepperoni', 590, 3600, [1, 7, 12]],
  ['meat-eater', 'The meat eater', 590, 3900, [1, 7, 12]],
  ['pesto-spud', 'Pesto & Spud', 590, 3400, [1, 7, 8]],
  ['bbq-chicken', 'BB Chicken', 590, 3700, [1, 7, 12]],
  ['ham-cheese', 'Ham & Cheese', 590, 3500, [1, 7, 12]],
];

const roman = [
  ['margherita', 'Margherita', 690, [1, 7]],
  ['marinara', 'Marinara', 690, [1]],
  ['marinara-7', 'Marinara (1, 7)', 790, [1, 7], 'marinara-vegan-pesto-12-inch'],
  ['ham-cheese', 'Ham & Cheese', 990, [1, 7, 12]],
  ['meat-eater', 'The meat eater', 990, [1, 7, 12]],
  ['pesto-spud', 'Pesto & Spud', 790, [1, 7, 8]],
  ['ham-mushroom', 'Ham & Mushroom', 990, [1, 7, 12]],
  ['the-celt', 'The celt', 990, [1, 7, 12]],
  ['bbq-chicken', 'BBQ Chicken', 990, [1, 7, 12]],
  ['pepperoni', 'Pepperoni', 990, [1, 7, 12], 'pepperoni'],
];

function product(id, name, category, price, allergens, photo, variants = []) {
  return { id, name, category, price, allergens, image: `/images/${photo}.webp`, variants, overrides: {} };
}

export const products = [
  ...['slices', 'pies'].flatMap((category) =>
    slices.map(([id, name, slice, pie, allergens, photo]) => product(
      `${category}-${id}`, name, category, category === 'slices' ? slice : pie, allergens,
      pizzaPhoto(`${photo ?? id}-slice`)
    ))
  ),
  ...roman.map(([id, name, price, allergens, photo]) =>
    product(`roman-${id}`, name, 'roman', price, allergens, pizzaPhoto(photo ?? `${id}-12-inch`))
  ),
  ...[
    ['pink-sauce', 'Pink sauce', [3, 7]],
    ['bbq-sauce', 'BBQ sauce', null],
    ['garlic', 'Garlic', [3, 10]],
    ['pesto-mayo', 'Pesto Mayo', [3, 7]],
    ['spicy', 'Spicy Sauce', null],
  ].map(([id, name, allergens]) => product(`dip-${id}`, name, 'dips', 150, allergens, pizzaPhoto(`${id}-dip`))),
  product('tiramisu', 'Da Costa Family Tiramisù', 'sweets', 490, null, 'Da-costa-family-tiramisu-Angelos-pizza', ['Classic', 'Strawberry', 'Nutella']),
  product('cheesecake', 'NY Style Cheesecake', 'sweets', 490, null, 'Cheescake-NY-Style-Angelos-pizza'),
  product('coca-cola', 'Coca Cola', 'drinks', 250, null, 'Drinks-coca-cola-Angelos-pizza'),
  product('san-pellegrino', 'San Pellegrino', 'drinks', 300, null, 'Drinks-San-Pellegrino-Limonata-and-Aranciata-Angelos-pizza'),
];
