'use strict';
const SCENES = [
  {
    id: 'ocean',
    name: 'Océan',
    caption: 'Coucher de soleil · Vagues douces',
    nature: 'ocean',
    music: 'none',
  },
  {
    id: 'forest',
    name: 'Forêt',
    caption: 'Sous-bois · Oiseaux et vent',
    nature: 'forest',
    music: 'none',
  },
  {
    id: 'rain',
    name: 'Pluie',
    caption: 'Fenêtre perlée · Pluie et piano',
    nature: 'rain',
    music: 'piano',
  },
  {
    id: 'night',
    name: 'Nuit étoilée',
    caption: 'Voie lactée · Musique méditative',
    nature: 'none',
    music: 'ambient',
  },
  {
    id: 'zen',
    name: 'Jardin zen',
    caption: 'Cascade · Eau ruisselante',
    nature: 'water',
    music: 'none',
  },
  {
    id: 'mountain',
    name: 'Montagne',
    caption: 'Lac alpin · Nature paisible',
    nature: 'mountain',
    music: 'none',
  },
  {
    id: 'clouds',
    name: 'Nuages',
    caption: 'Horizon pastel · Musique aérienne',
    nature: 'none',
    music: 'aerial',
  },
];
const MODES = [
  { id: 'calm', name: 'Retour au calme', minutes: 3 },
  { id: 'coherence', name: 'Cohérence cardiaque', minutes: 5 },
  { id: 'relax', name: 'Relaxation', minutes: 10 },
  { id: 'deep', name: 'Relaxation profonde', minutes: 15 },
  { id: 'sleep', name: 'Préparation au sommeil', minutes: 20 },
  { id: 'custom', name: 'Personnalisée', minutes: null },
];
const NATURAL = {
  none: { name: 'Aucun', tracks: [] },
  ocean: { name: 'Vagues de l’océan', tracks: [['ocean', 1]] },
  forest: {
    name: 'Oiseaux et vent',
    tracks: [
      ['birds', 0.75],
      ['wind', 0.2],
    ],
  },
  rain: { name: 'Pluie naturelle', tracks: [['rain', 1]] },
  water: { name: 'Ruissellement', tracks: [['water', 1]] },
  mountain: {
    name: 'Ruisseau et oiseaux',
    tracks: [
      ['brook', 0.85],
      ['birds', 0.35],
    ],
  },
  birds: { name: 'Oiseaux', tracks: [['birds', 1]] },
  wind: { name: 'Vent dans les pins', tracks: [['wind', 0.55]] },
  brook: { name: 'Ruisseau', tracks: [['brook', 1]] },
};
const MUSIC = {
  none: { name: 'Aucune', tracks: [] },
  piano: { name: 'Piano · Méditation', tracks: [['piano', 1]] },
  ambient: { name: 'Méditative · Kalimba', tracks: [['ambient', 1]] },
  cloud: { name: 'Satie · Gymnopédie', tracks: [['cloud', 1]] },
  aerial: { name: 'Aérienne · Fluidscape', tracks: [['aerial', 1]] },
};
const AUDIO_EXTENSION = 'mp3';
const assetAudio = (id) => `assets/audio/${id}.${AUDIO_EXTENSION}`;
