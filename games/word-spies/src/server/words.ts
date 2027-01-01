/**
 * The words on the cards. Common English things, short enough for a card on a small phone.
 *
 * Source: picked for this project from everyday vocabulary, one letter at a time. Not taken from
 * another game or a published list. Licence: MIT, like the rest of the repository.
 * "Sun" and "moon" are not in it, because the teams are called that.
 */
export const words: readonly string[] = `
  acorn alarm album almond anchor ankle apple apron arch arrow atlas attic autumn avocado axle
  badge bagel bakery balcony ball balloon bamboo banana bandage banjo barn basket bath beach
  bead beak beard beaver bed bee beetle bell belt bench berry bicycle blanket blender blossom
  boat bolt book boot bottle boulder bow bowl box bracelet branch bread breeze brick bridge
  broom brush bubble bucket bud buffet bulb bumper bunk butter button
  cabin cactus cake calendar camel camera candle canoe canvas canyon cape captain caramel
  caravan card carpet carrot cart castle cave ceiling cellar cello cereal chain chair chalk
  cheese cherry chess chimney choir cinema circle circus clay cliff cloak clock cloud clover
  clown coach coast coat cobweb cocoa coconut coin collar comb comet compass concert cone cookie
  coral corn cottage cotton couch cradle crane crayon cream cricket crown crumb crystal cube cup
  cupboard curtain cushion
  daisy dance dawn desert desk diary dice dinner dock doll dolphin donkey door dough dragon
  drawer dream dress drum duck dune dust
  eagle ear earring earth echo eclipse egg elbow elephant elevator engine envelope eraser
  fabric factory falcon fan farm feather fence ferry festival fiddle field fig finger fire flag
  flame flour flower flute foam fog folder forest fork fountain fox frame freckle frog frost
  fruit funnel
  galaxy garage garden garlic gate giraffe glacier glass glove glue goat goose granite grape
  grass gravel guitar gum
  hammer hammock hamster handle harbor harp harvest hat hay hazelnut hedge helmet hen hermit
  hill hinge hive holiday honey hoof hoop horizon horse hotel hour house
  ice igloo ink insect iron island ivy
  jacket jam jar jelly jewel jigsaw journal jug juice jungle
  kayak kennel kettle key keyboard kitchen kite kitten knee knot koala
  lace ladder ladle lake lamp lantern laundry lava lawn leaf leather lemon lens leopard letter
  library lid lily lime lion lizard lobster lock locker log loom luggage lunch
  magnet mailbox mango map maple marble market mask mast mattress meadow medal melon mermaid
  meteor mirror mitten mole monkey mop mosaic moss moth motor mountain mouse mud muffin mug
  museum mushroom mustard
  napkin necklace needle nest net newt noodle nose notebook nutmeg
  oak oasis oat ocean octopus office olive onion orbit orchard otter oven owl oyster
  paddle paint pajamas palace pancake panda paper parade parcel park parrot path peach peanut
  pear pebble pedal pelican pencil penguin pepper perfume piano pickle picnic pig pigeon pillow
  pilot pine pirate pizza planet plate plum pocket poem polish pond pony popcorn porch postcard
  potato pottery powder prism pudding puddle pumpkin puppet puppy purse puzzle pyramid
  quarry queue quill quilt quiz
  rabbit raccoon radio raft rain raisin rake ramp ranch recipe reef ribbon rice river road robin
  robot rocket roof rooster rope rose rug ruler
  sack saddle sail salad salt sand sandal sandwich satchel sauce saucer scarf school scissors
  scooter seal seed shadow shampoo sheep shelf shell shirt shoe shovel shower silk skate sketch
  ski sled sleeve slipper snail snow soap sock soup spice spider sponge spoon spring squirrel
  stable stadium stamp statue steam stone storm stove straw string sugar suitcase sunset swan
  sweater swing syrup
  table tail tailor tea teapot temple tent theater thimble thread throne thumb thunder ticket
  tiger tile toast toaster toe tomato tooth torch tortoise towel tower toy tractor train tray
  treasure tree trophy truck trumpet tub tulip tunnel turnip turtle twig
  umbrella uncle uniform
  valley vase velvet village vinegar violin volcano
  waffle wagon wallet walnut walrus watch wave wax weather whale wheat wheel whisker whistle
  willow window wing winter wizard wolf wool
  yacht yarn yogurt
  zebra zipper
`
  .trim()
  .split(/\s+/);

/** Words that go together, for the clues of bots. */
export const THEMES: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  Object.entries({
    animal: `beaver camel dolphin donkey elephant fox frog giraffe goat hamster hen horse kitten koala
      leopard lion lizard mole monkey mouse newt octopus otter panda pig pony puppy rabbit raccoon
      seal sheep snail squirrel tiger tortoise turtle walrus whale wolf zebra`,
    bird: 'crane duck eagle falcon goose hen owl parrot pelican penguin pigeon robin rooster swan',
    insect: 'bee beetle cricket moth spider',
    fruit: `apple avocado banana berry cherry coconut fig grape lemon lime mango melon olive orchard
      peach pear plum raisin`,
    vegetable: 'carrot corn garlic mushroom onion potato pumpkin salad tomato turnip',
    dessert: `cake caramel cookie cream honey jam jelly muffin pancake pudding sugar syrup waffle
      yogurt`,
    drink: 'cocoa juice tea',
    clothing: `apron belt boot cloak coat dress glove hat helmet jacket mitten necklace pajamas sandal
      scarf shirt shoe sleeve slipper sock sweater uniform`,
    music: `album banjo bell cello choir concert drum fiddle flute guitar harp piano radio
      trumpet violin whistle`,
    weather: 'breeze cloud fog frost ice rain snow storm thunder',
    furniture: 'bed bench bunk chair couch cupboard desk drawer shelf table',
    vehicle: `bicycle boat bumper canoe caravan cart coach engine ferry kayak raft rocket scooter sled
      tractor train truck wagon yacht`,
    building: `bakery barn cabin castle cinema cottage factory garage hotel house igloo library museum
      office palace school stable stadium temple theater tower`,
    tool: 'bolt broom brush bucket hammer ladder mop needle rake ruler scissors shovel',
    plant: `acorn bamboo blossom bud cactus clover daisy flower grass ivy leaf lily moss oak pine rose
      tree tulip twig willow`,
    body: 'ankle beard ear elbow finger knee nose tail thumb toe tooth',
    water: `bath beach coast fountain glacier lake ocean pond puddle reef river shower wave`,
    space: 'comet earth eclipse galaxy meteor orbit planet rocket',
    kitchen: `blender bowl cup fork jug kettle ladle mug oven plate saucer spoon stove teapot
      toaster`,
  }).map(([theme, list]) => [theme, new Set(list.split(/\s+/))]),
);

/** Whether the clue is, contains or is part of a word that is still hidden. */
export function givesAway(
  clue: string,
  cards: readonly { word: string; revealed: boolean }[],
): boolean {
  const letters = clue.toLowerCase().replace(/[^a-z]/g, '');
  return cards.some(
    ({ word, revealed }) => !revealed && (letters.includes(word) || word.includes(letters)),
  );
}
