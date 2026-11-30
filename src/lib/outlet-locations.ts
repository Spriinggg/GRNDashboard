// The 46 outlets and their map pins. This is a snapshot of the `outlets` table in Supabase (30 November 2026), kept in code so the
// pages that draw the map need no extra request. To add an outlet or fix a pin, change the table first, then update this list.
// source "osm" = a US Pizza shop found in OpenStreetMap. source "estimate" = the mall or town the outlet is in, not the shop door.
// A null lat and lng means no pin has been found yet: the outlet is listed but not drawn on the map.
export type Region = "klang" | "north" | "south" | "east";
export type PinSource = "osm" | "estimate" | null;
export type OutletLocation = { name: string; area: string; region: Region; lat: number | null; lng: number | null; source: PinSource };

export const outletLocations: OutletLocation[] = [
  { name: "Kelana Jaya", area: "Selangor", region: "klang", lat: 3.1039, lng: 101.59674, source: "estimate" },
  { name: "Kota Warisan", area: "Selangor", region: "klang", lat: 2.80784, lng: 101.69507, source: "osm" },
  { name: "Seri Kembangan", area: "Selangor", region: "klang", lat: 3.01314, lng: 101.69566, source: "osm" },
  { name: "SS15", area: "Selangor", region: "klang", lat: 3.07373, lng: 101.58864, source: "osm" },
  { name: "SS2", area: "Selangor", region: "klang", lat: 3.11284, lng: 101.62052, source: "osm" },
  { name: "USJ Taipan", area: "Selangor", region: "klang", lat: 3.04734, lng: 101.5843, source: "osm" },
  { name: "Dang Wangi", area: "Kuala Lumpur", region: "klang", lat: 3.15661, lng: 101.69888, source: "osm" },
  { name: "Pandan Indah", area: "Selangor", region: "klang", lat: 3.13312, lng: 101.75186, source: "osm" },
  { name: "Ampang", area: "Kuala Lumpur", region: "klang", lat: 3.15842, lng: 101.74725, source: "osm" },
  { name: "Ayer Keroh", area: "Melaka", region: "south", lat: 2.25599, lng: 102.29154, source: "estimate" },
  { name: "Kota Laksamana", area: "Melaka", region: "south", lat: 2.19523, lng: 102.23979, source: "estimate" },
  { name: "Seremban", area: "Negeri Sembilan", region: "south", lat: 2.7231, lng: 101.94006, source: "estimate" },
  { name: "Senawang", area: "Negeri Sembilan", region: "south", lat: 2.69067, lng: 101.97166, source: "estimate" },
  { name: "Batu Pahat", area: "Johor", region: "south", lat: 1.84726, lng: 102.93467, source: "estimate" },
  { name: "Mount Austin", area: "Johor", region: "south", lat: 1.54839, lng: 103.78678, source: "osm" },
  { name: "Skudai", area: "Johor", region: "south", lat: 1.53697, lng: 103.6621, source: "estimate" },
  { name: "Taman Universiti", area: "Johor", region: "south", lat: 1.53769, lng: 103.62863, source: "estimate" },
  { name: "Simee Ipoh", area: "Perak", region: "north", lat: 4.61599, lng: 101.11648, source: "osm" },
  { name: "Bundusan Sabah", area: "Sabah", region: "east", lat: 5.92507, lng: 116.09213, source: "estimate" },
  { name: "Greenlane", area: "Penang", region: "north", lat: 5.38572, lng: 100.30409, source: "osm" },
  { name: "Summerton", area: "Penang", region: "north", lat: 5.33899, lng: 100.30881, source: "osm" },
  { name: "Raja Uda", area: "Penang", region: "north", lat: 5.41503, lng: 100.37893, source: "osm" },
  { name: "Bukit Mertajam", area: "Penang", region: "north", lat: 5.36425, lng: 100.46099, source: "estimate" },
  { name: "Simpang Ampat", area: "Penang", region: "north", lat: 5.28118, lng: 100.4752, source: "osm" },
  { name: "Tanjung Tokong", area: "Penang", region: "north", lat: 5.44854, lng: 100.30562, source: "osm" },
  { name: "ST Rosyam Mall Klang", area: "Selangor", region: "klang", lat: 3.02366, lng: 101.47905, source: "estimate" },
  { name: "Sungai Petani", area: "Kedah", region: "north", lat: 5.64352, lng: 100.48695, source: "estimate" },
  { name: "Sri Petaling", area: "Kuala Lumpur", region: "klang", lat: 3.0671, lng: 101.69081, source: "osm" },
  { name: "EG Mall Inanam Sabah", area: "Sabah", region: "east", lat: 5.99224, lng: 116.13596, source: "estimate" },
  { name: "Dpulze Shopping Centre", area: "Selangor", region: "klang", lat: 2.92209, lng: 101.65108, source: "estimate" },
  { name: "SB Mall", area: "Selangor", region: "klang", lat: 3.20913, lng: 101.56374, source: "estimate" },
  { name: "Citta Mall", area: "Selangor", region: "klang", lat: 3.11218, lng: 101.57853, source: "estimate" },
  { name: "Mydin Subang Jaya", area: "Selangor", region: "klang", lat: 3.05898, lng: 101.5965, source: "estimate" },
  { name: "Banting", area: "Selangor", region: "klang", lat: 2.81345, lng: 101.50368, source: "osm" },
  { name: "Kamunting Taiping", area: "Perak", region: "north", lat: 4.89561, lng: 100.71914, source: "estimate" },
  { name: "Puchong Jaya", area: "Selangor", region: "klang", lat: 3.04499, lng: 101.62097, source: "osm" },
  { name: "Lotus Seberang Jaya", area: "Penang", region: "north", lat: 5.40563, lng: 100.40535, source: "estimate" },
  { name: "Batu Pahat Mall", area: "Johor", region: "south", lat: 1.86462, lng: 102.96329, source: "estimate" },
  { name: "Gamuda Cove", area: "Selangor", region: "klang", lat: 2.88278, lng: 101.6091, source: "estimate" },
  { name: "Kiara Bay", area: "Kuala Lumpur", region: "klang", lat: 3.17, lng: 101.65215, source: "estimate" },
  { name: "Anggun City", area: "Selangor", region: "klang", lat: 3.31912, lng: 101.53694, source: "estimate" },
  { name: "Lucernce Square", area: "Penang", region: "north", lat: null, lng: null, source: null },
  { name: "Hextar Empire City", area: "Selangor", region: "klang", lat: 3.16733, lng: 101.61589, source: "osm" },
  { name: "Vivacity Kuching", area: "Sarawak", region: "east", lat: 1.5268, lng: 110.3693, source: "estimate" },
  { name: "Taman Connaught", area: "Kuala Lumpur", region: "klang", lat: 3.0823, lng: 101.73433, source: "osm" },
  { name: "Kota Damansara", area: "Selangor", region: "klang", lat: 3.15367, lng: 101.59354, source: "estimate" },
];

export const REGION_LABEL: Record<Region, string> = { klang: "Klang Valley", north: "North", south: "South", east: "East Malaysia" };
