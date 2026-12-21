// build/blog-clusters.js
// Topical clusters for the blog. Each post sets `cluster: <key>` in its frontmatter,
// and the cluster's main guide also sets `pillar: true`.
// Order here = order of the sections on /blog.
module.exports = [
  {
    key: 'roadside',
    name: 'Roadside Emergency & Tyres',
    intro: 'Flat tyres, dead batteries, stuck wheel nuts and tyre pressure: what to do on the road and what to keep in your car.',
    shop: { href: '/car_accessories', label: 'Shop car tools & accessories' }
  },
  {
    key: 'steering',
    name: 'Steering Wheel Covers',
    intro: 'How to choose, fit and care for a steering wheel cover, and which materials last in Bangladesh heat.',
    shop: { href: '/car-steering-cover', label: 'Shop steering wheel covers' }
  },
  {
    key: 'interior',
    name: 'Car Interior, Comfort & Protection',
    intro: 'Floor mats, organisers, cushions and scratch protection for a cleaner, more comfortable car.',
    shop: { href: '/car_accessories', label: 'Shop car accessories' }
  },
  {
    key: 'car-history',
    name: 'Car History',
    intro: 'The stories behind the machines: the wheel, the first car, famous brands and the safety inventions we use every day.',
    shop: { href: '/product/diecast-alloy-cars', label: 'Shop die-cast model cars' }
  },
  {
    key: 'diecast',
    name: 'Die-Cast Model Cars',
    intro: 'Scales, materials and collecting tips for die-cast alloy model cars.',
    shop: { href: '/product/diecast-alloy-cars', label: 'Shop die-cast model cars' }
  },
  {
    key: 'guides',
    name: 'More Car Guides',
    intro: 'Buying guides and tips for car owners in Bangladesh.',
    shop: { href: '/car_accessories', label: 'Shop car accessories' }
  }
];
