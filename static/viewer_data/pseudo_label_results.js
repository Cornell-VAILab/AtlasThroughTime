/* Paper Tab. 3 (pseudo-label training with different training pairs), written by
   scripts/export_pseudo_label_results.py from paper/tables/pseudo_label_pair_types.tex. */
window.MAP_PSEUDO_RESULTS = {
 "source": "paper/tables/pseudo_label_pair_types.tex (Tab. 3, PCK@1% per GCP)",
 "groups": [
  {
   "name": "Standard"
  },
  {
   "name": "Cross-Style"
  },
  {
   "name": "Cross-Era"
  },
  {
   "name": "E2E"
  }
 ],
 "series": [
  {
   "short": "O",
   "name": "Original pairs only (O)",
   "color": "#00b894"
  },
  {
   "short": "O+U",
   "name": "Original + Unlabeled (O+U)",
   "color": "#257de0"
  },
  {
   "short": "O+A",
   "name": "Original + Cross-era Anchor (O+A)",
   "color": "#f47230"
  },
  {
   "short": "O+U+A",
   "name": "Original + both (O+U+A)",
   "color": "#6a4ce2"
  }
 ],
 "values": [
  [
   73.3,
   70.8,
   55.4,
   56.9
  ],
  [
   80.3,
   77.5,
   57.1,
   67.4
  ],
  [
   75.9,
   73.2,
   60.8,
   64.1
  ],
  [
   80.2,
   77.6,
   62.7,
   68.1
  ]
 ]
};
