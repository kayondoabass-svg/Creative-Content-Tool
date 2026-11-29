# Local teaching reference data

No runtime request to an external dictionary or map API is needed.

- `en.aff`, `en.dic`, `DICTIONARY-LICENSE`: downloaded from
  https://github.com/wooorm/dictionaries/tree/main/dictionaries/en .
  US English Hunspell dictionary. Preserve the supplied licence and notices.
  This is a spelling lexicon, not a definitions database or grammar checker.
- `countries.geojson`: Natural Earth `ne_110m_admin_0_countries`,
  https://github.com/nvkelso/natural-earth-vector/tree/master/geojson .
  Natural Earth data is public domain:
  https://www.naturalearthdata.com/about/terms-of-use/ .
  Dataset resolution is 1:110 million. Small states and islands may be absent.
  Boundaries are generalized and include disputed areas; this dataset is not
  authoritative for sovereignty, navigation, historical maps or street geography.

The release ships these snapshots. Updates must be reviewed and tested, not
downloaded automatically during a teacher request. Release Git history identifies
the exact bytes; generated documents record the accuracy engine version.
