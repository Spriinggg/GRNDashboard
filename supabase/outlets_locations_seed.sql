-- Map pins for the 46 outlets. Applied to Supabase on 30 November 2026.
-- source 'osm'      = the position of a US Pizza shop in OpenStreetMap (matched by area, not yet checked on the ground).
-- source 'estimate' = the position of the mall or town the outlet is in. Good enough to show the area, not the shop door.
-- Nothing here is confirmed: location_confirmed stays false until someone checks the pin on Google Maps.
-- Lucernce Square has no pin yet (not found in OpenStreetMap). It stays null, so it is not drawn on the map.
update public.outlets o set lat = v.lat, lng = v.lng, location_source = v.src
from (values
  ('Pandan Indah',           3.13312, 101.75186, 'osm'),
  ('Ampang',                 3.15842, 101.74725, 'osm'),
  ('Simee Ipoh',             4.61599, 101.11648, 'osm'),
  ('Mount Austin',           1.54839, 103.78678, 'osm'),
  ('USJ Taipan',             3.04734, 101.58430, 'osm'),
  ('Raja Uda',               5.41503, 100.37893, 'osm'),
  ('Dang Wangi',             3.15661, 101.69888, 'osm'),
  ('Tanjung Tokong',         5.44854, 100.30562, 'osm'),
  ('Banting',                2.81345, 101.50368, 'osm'),
  ('Sri Petaling',           3.06710, 101.69081, 'osm'),
  ('Simpang Ampat',          5.28118, 100.47520, 'osm'),
  ('Puchong Jaya',           3.04499, 101.62097, 'osm'),
  ('Taman Connaught',        3.08230, 101.73433, 'osm'),
  ('Seri Kembangan',         3.01314, 101.69566, 'osm'),
  ('SS2',                    3.11284, 101.62052, 'osm'),
  ('SS15',                   3.07373, 101.58864, 'osm'),
  ('Hextar Empire City',     3.16733, 101.61589, 'osm'),
  ('Summerton',              5.33899, 100.30881, 'osm'),
  ('Kota Warisan',           2.80784, 101.69507, 'osm'),
  ('Greenlane',              5.38572, 100.30409, 'osm'),
  ('SB Mall',                3.20913, 101.56374, 'estimate'),
  ('ST Rosyam Mall Klang',   3.02366, 101.47905, 'estimate'),
  ('Vivacity Kuching',       1.52680, 110.36930, 'estimate'),
  ('EG Mall Inanam Sabah',   5.99224, 116.13596, 'estimate'),
  ('Bundusan Sabah',         5.92507, 116.09213, 'estimate'),
  ('Mydin Subang Jaya',      3.05898, 101.59650, 'estimate'),
  ('Batu Pahat',             1.84726, 102.93467, 'estimate'),
  ('Batu Pahat Mall',        1.86462, 102.96329, 'estimate'),
  ('Skudai',                 1.53697, 103.66210, 'estimate'),
  ('Taman Universiti',       1.53769, 103.62863, 'estimate'),
  ('Kota Laksamana',         2.19523, 102.23979, 'estimate'),
  ('Ayer Keroh',             2.25599, 102.29154, 'estimate'),
  ('Seremban',               2.72310, 101.94006, 'estimate'),
  ('Senawang',               2.69067, 101.97166, 'estimate'),
  ('Kamunting Taiping',      4.89561, 100.71914, 'estimate'),
  ('Sungai Petani',          5.64352, 100.48695, 'estimate'),
  ('Bukit Mertajam',         5.36425, 100.46099, 'estimate'),
  ('Lotus Seberang Jaya',    5.40563, 100.40535, 'estimate'),
  ('Kiara Bay',              3.17000, 101.65215, 'estimate'),
  ('Citta Mall',             3.11218, 101.57853, 'estimate'),
  ('Dpulze Shopping Centre', 2.92209, 101.65108, 'estimate'),
  ('Gamuda Cove',            2.88278, 101.60910, 'estimate'),
  ('Kota Damansara',         3.15367, 101.59354, 'estimate'),
  ('Kelana Jaya',            3.10390, 101.59674, 'estimate'),
  ('Anggun City',            3.31912, 101.53694, 'estimate')
) as v(name, lat, lng, src)
where o.name = v.name;
