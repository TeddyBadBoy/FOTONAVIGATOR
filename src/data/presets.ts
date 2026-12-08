import { TargetLocation } from '../types';
import parkAlphaImg from '../assets/images/recon_park_alpha_1796482844673.jpg';
import pkinWarsawImg from '../assets/images/recon_pkin_warsaw_1796482844733.jpg';
import gdanskCraneImg from '../assets/images/recon_gdansk_crane_1796482845004.jpg';
import wawelGateImg from '../assets/images/recon_wawel_gate_1796482845682.jpg';
import korzennaTreesImg from '../assets/images/recon_korzenna_trees_1796482846841.jpg';

export const PRESET_TARGETS: TargetLocation[] = [
  {
    id: 'target-p1',
    name: 'P1: Aleja Parkowa Alpha (Warszawa)',
    codeName: 'FIELD_P1',
    lat: 52.185114,
    lng: 21.070855,
    altitude: 88,
    description: 'Punkt orientacyjny P1 – łuk ścieżki z płyt betonowych, pień brzozy i dębu z odsłoniętymi korzeniami oraz latarnia parkowa.',
    hint: 'Porównaj układ pni brzozy i dębu po prawej względem łuku krawężnika oraz latarni po lewej.',
    referenceImageUrl: parkAlphaImg,
    targetPointClue: 'Podstawa pnia brzozy przy krawędzi trawnika.',
  },
  {
    id: 'case-4',
    name: 'P2: Ul. Korzenna 22 – Siatka i Drzewo (Warszawa)',
    codeName: 'KORZENNA_22',
    lat: 52.18534,
    lng: 21.07092,
    altitude: 89,
    description: 'Punkt orientacyjny przy ul. Korzennej 22. Rozwidlony pień drzewa za metalową siatką ogrodzeniową przy chodniku z płyt.',
    hint: 'Zwróć uwagę na charakterystyczne rozwidlenie konarów za ogrodzeniem oraz kierunek cieni na jezdni.',
    referenceImageUrl: korzennaTreesImg,
    targetPointClue: 'Podstawa pnia drzewa za metalową siatką.',
  },
  {
    id: 'case-1',
    name: 'Pałac Kultury i Nauki – Wejście Główne (Warszawa)',
    codeName: 'WARSAW_PKIN',
    lat: 52.23195,
    lng: 21.00672,
    altitude: 110,
    description: 'Wejście główne od strony Placu Defilad z rzędami monumentalnych kolumn, rzeźbami oraz szerokimi granitowymi schodami.',
    hint: 'Zwróć uwagę na symetrię schodów, latarnie kute oraz układ 4 kolumn portalu.',
    referenceImageUrl: pkinWarsawImg,
    targetPointClue: 'Środek głównego portalu wejściowego.',
  },
  {
    id: 'case-2',
    name: 'Żuraw Gdański nad Motławą (Gdańsk)',
    codeName: 'GDANSK_ZURAW',
    lat: 54.35063,
    lng: 18.65778,
    altitude: 5,
    description: 'Historyczny dźwig portowy przy Długim Pobrzeżu z drewnianą częścią wyciągową między ceglanymi basztami.',
    hint: 'Stań na brukowanym nabrzeżu z balustradą i pachołkami cumowniczymi naprzeciw fasady.',
    referenceImageUrl: gdanskCraneImg,
    targetPointClue: 'Przejście bramne pod drewnianą konstrukcją dźwigu.',
  },
  {
    id: 'case-3',
    name: 'Zamek Królewski na Wawelu – Brama (Kraków)',
    codeName: 'KRAKOW_WAWEL',
    lat: 50.05411,
    lng: 19.93542,
    altitude: 220,
    description: 'Podejście brukowaną drogą pod kamienną bramę łukową oraz ceglany mur kurtynowy porośnięty bluszczem.',
    hint: 'Wypatruj ceglanego muru po lewej, metalowej balustrady po prawej i łukowej bramy kamiennej.',
    referenceImageUrl: wawelGateImg,
    targetPointClue: 'Łuk wejściowy kamiennej bramy wjazdowej.',
  },
];

export const DEFAULT_RECON_IMAGE = parkAlphaImg;
