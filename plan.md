# Cookie Cutter Designer
 
Bouw een webapp waarmee ik koekjesvormen (en uitdrukvormen) voor 3D-printen ontwerp en als STL exporteer. De app draait volledig in de browser, zonder backend.
 
## Doel
 
Ik kies of teken een vorm, stel maat en wanddikte in, zie direct een 3D-preview en download een printklare STL. Eén vorm moet in meerdere maten tegelijk te exporteren zijn, met een constante wanddikte (niet gewoon schalen).
 
## Context
 
- Printer: Ender 3 S1 Pro, nozzle 0,4 mm, meestal PLA, Cura als slicer.
- Gebruik: klei of polymeerklei, soms koekjesdeeg. PLA is niet ideaal voor voedselcontact, toon hiervoor een korte waarschuwing in de UI.
- Eenheden zijn overal millimeters.
- UI-taal: Nederlands. Code, variabelen en commits: Engels.
- Ik ben Full Stack Developer (React, TypeScript, Laravel). Houd de code netjes en getypeerd, geen overengineering.
 
## Techstack
 
- Vite + React + TypeScript
- Three.js (via `@react-three/fiber` en `@react-three/drei`) voor de 3D-preview
- `clipper2-js` of `js-angusj-clipper` voor polygon offsets, met mitre-joins zodat scherpe punten (kattenoren) scherp blijven
- `three/examples/jsm/exporters/STLExporter` voor STL-export (binary)
- `jszip` voor batch-export van meerdere maten
- Vitest voor tests
- Optioneel in fase 3: `manifold-3d` (WASM) voor echte booleans
 
## Geometrie van een koekjesvorm
 
Gegeven een gesloten 2D-outline (polygon) `inner` in mm:
 
1. **Flange (rand):** `inner` offset met `wall + flangeWidth`, min `inner`, extrusie `flangeThickness`. Dit ligt op z = 0 en komt op het printbed.
2. **Wand:** `inner` offset met `wall`, min `inner`, extrusie van `flangeThickness` tot `height - taper`.
3. **Snijkant:** het bovenste stuk (`taper` lang) loopt in stappen (6 slices) taps toe van `wall` naar `edge`. De taper zit aan de buitenkant, de binnenkant blijft recht.
4. Alle delen samen vormen één solide. Als ze losse shells zijn moet de export dat niet breken (Cura voegt overlappende shells samen), maar de test hieronder eist een geldige, gesloten mesh.
 
Standaardwaarden: `wall = 1.2` (3 lijnen bij 0,4 mm), `edge = 0.6`, `height = 14`, `flangeThickness = 2`, `flangeWidth = 5`, `taper = 3`, `clearance = 0.1` (de snijmaat is `inner` plus clearance).
 
Printrichting: flange op het bed, snijkant omhoog. Toon dit in de UI en in de bestandsnaam hoeft het niet.
 
## Uitdrukvorm (stempelmodus)
 
Tweede modus: een blok met een holte in de vorm, voor klei die je erin drukt.
 
- Blok: standaard 56 x 56 x 9 mm met afgeronde hoeken (straal 4), instelbaar. Het blok moet altijd minstens 10 mm rondom de vorm uitsteken.
- Holte: diepte 4 mm, speling 0,15 mm, lichte schuine wand (draft) van ongeveer 0,06 mm per 0,5 mm diepte, gebouwd uit gestapelde slices met groeiende offset.
- Twee halfronde uitsparingen aan de zijkanten om de vorm vast te pakken.
 
## Functies per fase
 
### Fase 1: MVP
 
- Presets: kattenkop (zie hieronder), cirkel, hartje, ster, ovaal.
- Parameters in een zijpaneel met sliders en getalvelden: breedte of hoogte (de andere volgt de verhouding), wand, snijkant, hoogte, rand, taper.
- Live 3D-preview met orbit-camera en een zichtbare maatlijn.
- STL-export van de huidige instelling.
- Waarschuwingen: wand dunner dan 2 x nozzle-lijnbreedte, wand niet deelbaar door 0,4 (tip: 1,2 of 1,6), kleinste detail (ooruiteinden) smaller dan 1 mm, hoogte groter dan 20 mm.
 
### Fase 2: eigen vormen en batch
 
- SVG importeren (alleen de buitenste gesloten path, curves omzetten naar polygon met instelbare tolerantie) en automatisch naar mm schalen.
- Punteneditor: punten slepen, toevoegen en verwijderen, optioneel spiegelsymmetrie rond de y-as. Dit is de manier om zelf een vorm te tekenen.
- Hoekafronding per vorm (0 voor scherpe punten, tot circa 2 mm).
- Batch-export: een lijst maten (bijvoorbeeld 25, 30, 35, 45, 55) geeft een zip met één STL per maat. Bestandsnaam: `<vormnaam>_<breedte>mm.stl`.
- Instellingen en eigen vormen opslaan in `localStorage` en als JSON exporteren en importeren.
 
### Fase 3: extra
 
- Uitdrukvorm-modus (zie hierboven).
- Pusher-stempel als tweede onderdeel: een plaat die in de cutter past met een handvat, zodat je de klei eruit kunt duwen.
- Binnenstructuur: optionele lijnen in de cutter voor detail (ogen, snorharen) als dunne ribben, die ook op de stempel komen.
- Foto naar vorm: een afbeelding laden, drempelwaarde instellen, contour tracen en als outline gebruiken. Gebruik hiervoor een contour-trace in de browser, geen server.
- 3MF-export naast STL.
 
## Kattenkop-preset
 
Rechterhelft van de outline in mm (y omhoog, x = 0 is de middellijn), met de bovenkant bij de notch tussen de oren beginnend en de klok mee:
 
```
upper = [(0, 9.4), (7.5, 11.2), (12.3, 18.0), (15.2, 9.6), (17.3, 4.5), (17.5, 1.0)]
```
 
Daarna de wangen en kin: voor `a` van 0 tot pi/2 in 28 stappen (eerste weglaten):
 
```
x = 17.5 * cos(a) ** (2 / 2.7)
y = 1.0 - 16.0 * sin(a) ** (2 / 2.7)
```
 
Spiegel de helft rond de y-as voor de linkerkant. Maak de outline gesloten, ronde hem af met `buffer(0.25).buffer(-0.5).buffer(0.25)` (kleine radius zodat de oortippen scherp blijven) en schaal uniform naar de gewenste breedte. De standaardbreedte is 35 mm.
 
Een werkende Python-referentie met dezelfde geometrie staat in `reference/kattenkop_cutter.py`. Gebruik die om je uitkomsten mee te vergelijken (bounding box en wanddikte), niet als te porteren code.
 
## Mappenstructuur (voorstel)
 
```
src/
  geometry/        # pure functies, geen React: outline, offset, slices, mesh
  shapes/          # presets en SVG-import
  export/          # STL en zip
  ui/              # paneel, viewer, waarschuwingen
  App.tsx
tests/
reference/         # kattenkop_cutter.py
```
 
Houd `geometry/` los van React en Three zodat het testbaar is. Geef een mesh terug als platte arrays (vertices en indices) en laat een dunne laag het omzetten naar Three-geometrie.
 
## Tests en acceptatie
 
- Unit tests voor offsets: de wanddikte op meerdere punten van de outline is `wall`, met een marge van 0,05 mm.
- De bounding box van de standaard kattenkop bij 35 mm is circa 47,6 x 45,4 x 14 mm (inclusief rand).
- Elke geëxporteerde STL is een geldige gesloten mesh (geen open randen), gecontroleerd in een test.
- Uniforme schaling mag de wanddikte niet veranderen: 25 mm en 55 mm hebben beide wand 1,2.
- De app start met `npm install && npm run dev` zonder verdere setup.
 
## Werkwijze
 
- Begin met fase 1 en laat me tussendoor een screenshot of de draaiende app zien voordat je aan fase 2 begint.
- Stel geen backend, database of inlog voor.
- Vraag eerst als je een keuze moet maken die de gebruiker raakt (bijvoorbeeld 3MF versus STL), niet bij technische details.
- Geen em-dashes of opgeblazen tekst in UI-teksten, houd ze kort en duidelijk.
 