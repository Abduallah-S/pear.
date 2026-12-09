import { calculateDistanceMiles } from '../../engine/haversine';
import { licenseFromUrl } from '../../lib/discovery/commonsPhotoLicense';
import type {
  VenuePhotoIdentity,
  VerifiedVenuePhoto,
} from '../../lib/discovery/venuePhotoVerification';

type PhotoCredit = [
  id: string,
  file: string,
  author: string,
  license:
    | `licenses/by${'' | '-sa'}/${'2.0' | '2.5' | '3.0' | '4.0'}`
    | `publicdomain/${'mark' | 'zero'}/1.0`,
  attribution?: string,
];

const credits: readonly PhotoCredit[] = [
  [
    '9-11-memorial',
    '9-11 Memorial and Museum (28815276064).jpg',
    'Paul Sableman',
    'licenses/by/2.0',
  ],
  [
    'american-indian',
    'US Custom House NYC.jpg',
    'Micki L. Katz',
    'licenses/by-sa/4.0',
  ],
  [
    'balthazar',
    'Balthazar on Spring Street.jpg',
    'Ralph Daily',
    'licenses/by/2.0',
  ],
  [
    'battery',
    'Battery Park (New York, New York) (43984242850).jpg',
    'JJBers from Willimantic, Connecticut, USA',
    'licenses/by/2.0',
  ],
  [
    'birdland',
    'Birdland Jazz Club (55283714363).jpg',
    'Ajay Suresh',
    'licenses/by/4.0',
  ],
  [
    'brooklyn-bridge',
    'Brooklyn Bridge and the Lower Manhattan skyline from Pebble Beach, New York.jpg',
    'Christian David',
    'licenses/by-sa/4.0',
  ],
  [
    'bryant-park',
    'New-York - Bryant Park.jpg',
    'Jean-Christophe BENOIST',
    'licenses/by/3.0',
  ],
  [
    'castle-clinton',
    'Battery Park Oct 2022 07.jpg',
    'Epicgenius',
    'licenses/by-sa/4.0',
  ],
  [
    'central-park',
    'Merchants Gate, Central Park 01.jpg',
    'Jay Dobkin',
    'licenses/by-sa/4.0',
  ],
  [
    'chelsea-market',
    'Chelsea Market entrance.jpg',
    'Beyond My Ken',
    'licenses/by-sa/4.0',
  ],
  ['cooper-hewitt', '5 Av Sep 2022 64.jpg', 'Epicgenius', 'licenses/by-sa/4.0'],
  [
    'dizzys',
    'Live at Dizzy’s Club NYC 2.jpg',
    'Erik Bardin',
    'licenses/by-sa/4.0',
  ],
  [
    'eataly-flatiron',
    'Flatiron District September 2024 177.jpg',
    'Kidfly182',
    'licenses/by/4.0',
  ],
  [
    'empire-state',
    'The Empire State Building on a sunny day.jpg',
    'Jruizalvarez',
    'licenses/by-sa/4.0',
  ],
  [
    'federal-hall',
    'Federal Hall NYC NY.JPG',
    'Jared Kofsky',
    'licenses/by-sa/3.0',
  ],
  [
    'flatiron',
    'Flatiron Building of New York.jpg',
    'Olga1969',
    'licenses/by-sa/4.0',
  ],
  [
    'fraunces',
    'Fraunces Tavern (55314253205).jpg',
    'Ajay Suresh',
    'licenses/by/4.0',
  ],
  ['frick', 'Frick Collection New York cour.jpg', 'CVB', 'licenses/by-sa/4.0'],
  [
    'grand-central',
    'Image-Grand central Station Outside Night 2.jpg',
    'Fcb981',
    'licenses/by-sa/3.0',
    'Eric Baetscher',
  ],
  [
    'guggenheim',
    'Solomon R. Guggenheim Museum (48059131351).jpg',
    'Ajay Suresh from New York, NY, USA',
    'licenses/by/2.0',
  ],
  ['high-line', 'High Line Park.jpg', 'Saggittarius A', 'licenses/by-sa/4.0'],
  [
    'intrepid',
    'Intrepid Museum (49052290092).jpg',
    'Ajay Suresh from New York, NY, USA',
    'licenses/by/2.0',
  ],
  [
    'jazz-standard',
    'Blue Note Jazz Club, New York City.jpg',
    'Hantsheroes',
    'licenses/by-sa/4.0',
  ],
  [
    'johns-bleecker',
    "John's of Bleecker Street exterior (01525).jpg",
    'Rhododendrites',
    'licenses/by-sa/4.0',
  ],
  [
    'katz-deli',
    "Outside of Katz's Delicatessen (9379684265).jpg",
    'City Foodsters',
    'licenses/by/2.0',
  ],
  [
    'madison-square',
    'Madison Square Park from Above at Night New York City.jpg',
    'alq666',
    'licenses/by/2.0',
  ],
  [
    'mcny',
    'Museum of the City of New York 1220 Fifth Avenue from west.jpg',
    'Beyond My Ken',
    'licenses/by-sa/4.0',
  ],
  [
    'met',
    'Metropolitan Museum of Art (The Met) - Central Park, NYC.jpg',
    'Hugo Schneider',
    'licenses/by-sa/2.0',
  ],
  ['moma', 'MoMa NY USA 1.jpg', 'hibino', 'licenses/by/2.0'],
  [
    'morgan',
    'Morgan Library & Museum, New York 2017 02.jpg',
    'Photograph by Mike Peel (www.mikepeel.net).',
    'licenses/by-sa/4.0',
  ],
  [
    'neue-galerie',
    'Neue Galerie New York (51333722560).jpg',
    'Eden, Janine and Jim from New York City',
    'licenses/by/2.0',
  ],
  [
    'st-patricks',
    "St. Patrick's Cathedral - 2026 (55284018525).jpg",
    'Ajay Suresh',
    'licenses/by/4.0',
  ],
  [
    'tenement',
    '97 Orchard Street Front.jpg',
    'Fletcher6',
    'licenses/by-sa/3.0',
  ],
  [
    'tick-tock-diner',
    'Tick Tock Diner at night, exterior view, NYC February 2023.jpg',
    'Mobilus In Mobili',
    'licenses/by-sa/2.0',
  ],
  [
    'times-square',
    '204a.TimesSquare.NYC.30June2019 (49113422033).jpg',
    'Elvert Barnes',
    'licenses/by-sa/2.0',
  ],
  ['veselka', 'Veselka (55380948638).jpg', 'ajay_suresh', 'licenses/by/4.0'],
  [
    'village-vanguard',
    'Village Vanguard, 178 7th Ave S, New York, NY 10014, August 2008.jpg',
    'Dada1960',
    'licenses/by-sa/4.0',
  ],
  [
    'washington-square',
    'Washington Square Park (51659533217).jpg',
    'ajay_suresh',
    'licenses/by/2.0',
  ],
  [
    'whitney',
    'Whitney Museum of American Art (49051573133).jpg',
    'Ajay Suresh from New York, NY, USA',
    'licenses/by/2.0',
  ],
];

type LandmarkPhoto = [
  photo: PhotoCredit,
  lat: number,
  lng: number,
  names: readonly string[],
  maxDistanceMeters?: number,
];

const landmarks: readonly LandmarkPhoto[] = [
  [
    [
      'world-art-institute-of-chicago',
      'Art Institute of Chicago (51575570710).jpg',
      'ajay_suresh',
      'licenses/by/2.0',
    ],
    41.879444,
    -87.623889,
    [
      'Art Institute of Chicago',
      'The Art Institute of Chicago',
      'Art Institute Chicago',
      'Chicago Art Institute',
    ],
  ],
  [
    [
      'world-borough-market',
      'Borough Market (4701274756).jpg',
      'Jeremy Keith from Brighton & Hove, United Kingdom',
      'licenses/by/2.0',
    ],
    51.505556,
    -0.090833,
    ['Borough Market'],
  ],
  [
    [
      'world-boston-common',
      'Lawn of Boston Common.jpg',
      'Shiyang Hu',
      'licenses/by-sa/4.0',
    ],
    42.355,
    -71.0655,
    ['Boston Common', 'Boston Common Park'],
    250,
  ],
  [
    [
      'world-british-museum',
      'British Museum from NE 2.JPG',
      'Ham',
      'licenses/by-sa/3.0',
    ],
    51.519444,
    -0.126944,
    ['British Museum', 'The British Museum'],
  ],
  [
    [
      'world-colosseum',
      'Exterior of Roman Colosseum.jpg',
      'Formermanas',
      'licenses/by-sa/4.0',
    ],
    41.8902,
    12.4922,
    ['Colosseum', 'Colosseo', 'The Colosseum', 'Flavian Amphitheatre'],
    180,
  ],
  [
    [
      'world-forbidden-city',
      'Forbidden City 2018-05 Beijing.jpg',
      'Melenda Petermann',
      'publicdomain/zero/1.0',
    ],
    39.91583,
    116.39083,
    ['Forbidden City', 'The Forbidden City', '紫禁城', '故宫', '故宮'],
    400,
  ],
  [
    [
      'world-galleria-borghese',
      'Facade - Galleria Borghese - Rome - Italy 2015 (2).JPG',
      'José Luiz',
      'licenses/by-sa/4.0',
      '© José Luiz Bernardes Ribeiro',
    ],
    41.91417,
    12.49217,
    ['Galleria Borghese', 'Borghese Gallery', 'Borghese Gallery and Museum'],
  ],
  [
    [
      'world-giolitti',
      'GiolittiCafeRoma.jpg',
      'Tino Warinowski (Chino at English Wikipedia)',
      'publicdomain/mark/1.0',
    ],
    41.9013,
    12.4774,
    ['Giolitti'],
  ],
  [
    [
      'world-isabella-stewart-gardner-museum',
      '20180527 - 05 - Boston, MA (Isabella Stewart Gardner Museum).jpg',
      'Andre Carrotflower',
      'licenses/by-sa/4.0',
    ],
    42.33861,
    -71.09889,
    ['Isabella Stewart Gardner Museum', 'Gardner Museum'],
  ],
  [
    [
      'world-jardin-des-tuileries',
      'Jardin des Tuileries.jpg',
      'Anniev',
      'licenses/by-sa/3.0',
    ],
    48.8637,
    2.327,
    ['Jardin des Tuileries', 'Tuileries Garden', 'Tuileries Gardens'],
    350,
  ],
  [
    [
      'world-millennium-park',
      'Millennium Square, Chicago, Illinois (9181701264).jpg',
      'Ken Lund from Reno, Nevada, USA',
      'licenses/by-sa/2.0',
    ],
    41.8825,
    -87.6225,
    ['Millennium Park', 'Millennium Park (Chicago)'],
    180,
  ],
  [
    [
      'world-musee-dorsay',
      "Musée d'Orsay, North-West view, Paris 7e 140402.jpg",
      'DXR',
      'licenses/by-sa/3.0',
      'Daniel Vorndran / DXR',
    ],
    48.85997,
    2.32653,
    ['Musée d’Orsay', 'Orsay Museum', 'Museo de Orsay'],
    150,
  ],
  [
    [
      'world-palace-of-westminster',
      'Palace of Westminster as seen from Westminster Bridge.jpg',
      'ThatsTheBoss',
      'publicdomain/zero/1.0',
    ],
    51.499444,
    -0.124167,
    ['Palace of Westminster', 'Houses of Parliament', 'Westminster Palace'],
    180,
  ],
  [
    [
      'world-pike-place-market',
      'Pike Place Market in Seattle.jpg',
      'Ashley98lee',
      'licenses/by-sa/4.0',
    ],
    47.60944,
    -122.34167,
    ['Pike Place Market'],
    170,
  ],
  [
    [
      'world-sagrada-familia',
      'Sagrada Família. Nativity Facade.jpg',
      'Andrew Moore',
      'licenses/by-sa/2.0',
    ],
    41.4036,
    2.1744,
    ['Sagrada Família', 'La Sagrada Família', 'Basílica de la Sagrada Família'],
    160,
  ],
  [
    [
      'world-senso-ji',
      'Sensoji 2023.jpg',
      'Akonnchiroll',
      'publicdomain/zero/1.0',
    ],
    35.714556,
    139.796639,
    [
      'Sensō-ji',
      'Sensō-ji Temple',
      'Sensoji Temple',
      'Sensoji',
      'Asakusa Kannon',
      '浅草寺',
    ],
    160,
  ],
  [
    [
      'world-space-needle',
      'The Seattle Space Needle.jpg',
      'Nancyswikiaccount',
      'licenses/by-sa/4.0',
    ],
    47.6204,
    -122.3491,
    ['Space Needle', 'The Space Needle'],
  ],
  [
    [
      'world-tokyo-tower',
      'Tokyo Tower 2023.jpg',
      'Akonnchiroll',
      'licenses/by-sa/4.0',
    ],
    35.658611,
    139.745556,
    ['Tokyo Tower', '東京タワー'],
  ],
  [
    [
      'world-ueno-park',
      'Ueno park.jpg',
      'Bernard Gagnon',
      'licenses/by-sa/3.0',
    ],
    35.712222,
    139.771111,
    ['Ueno Park', 'Ueno Imperial Grant Park', '上野公園'],
    350,
  ],
  [
    [
      'world-union-oyster-house',
      'Union-oyster-house-1.jpg',
      'Schneidz',
      'licenses/by-sa/3.0',
    ],
    42.3612,
    -71.0569,
    ['Union Oyster House'],
  ],
];

const photos = new Map<string, VerifiedVenuePhoto>();
for (const [id, file, author, licensePath, attribution] of [
  ...credits,
  ...landmarks.map(([photo]) => photo),
]) {
  const license = licenseFromUrl(
    `https://creativecommons.org/${licensePath}/`,
    true,
  );
  if (!license) continue;

  photos.set(id, {
    file,
    thumbnailUrl: `${import.meta.env.BASE_URL}data/venue-photos/${id}.png`,
    sourceUrl: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replaceAll(' ', '_'))}`,
    author,
    attribution,
    ...license,
  });
}

const nycPhotoLocations = [
  {
    id: 'chelsea-market',
    name: 'Chelsea Market',
    lat: 40.7424,
    lng: -74.0061,
    street: '75 9th Ave',
  },
  {
    id: 'katz-deli',
    name: 'Katz’s Delicatessen',
    lat: 40.7223,
    lng: -73.9874,
    street: '205 E Houston St',
  },
];

function normalizedName(name: string) {
  return name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

function numberedStreet(address: string | undefined) {
  const street = address?.split(',')[0].trim();
  if (!street || !/^\d+[a-z]?\s/i.test(street)) return;
  return normalizedName(
    street
      .replace(/\bavenue\b/gi, 'Ave')
      .replace(/\bstreet\b/gi, 'St')
      .replace(/\beast\b/gi, 'E'),
  );
}

export function getCuratedVenuePhoto(venue: VenuePhotoIdentity) {
  const photo = photos.get(venue.id);
  if (photo) return photo;

  const name = normalizedName(venue.name);
  const street = numberedStreet(venue.address);
  const nycLocation = nycPhotoLocations.find(
    (location) =>
      normalizedName(location.name) === name &&
      (!street || numberedStreet(location.street) === street) &&
      calculateDistanceMiles(venue, location) * 1609.344 <= 100,
  );
  if (nycLocation) return photos.get(nycLocation.id);

  const landmark = landmarks.find(
    ([, lat, lng, names, maxDistance = 100]) =>
      names.some((candidate) => normalizedName(candidate) === name) &&
      calculateDistanceMiles(venue, { lat, lng }) * 1609.344 <= maxDistance,
  );
  return landmark && photos.get(landmark[0][0]);
}
