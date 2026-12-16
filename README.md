# Sponsoren – Autocross Haarlemmermeer

Hiermee beheer je de sponsorlogo's van [autocrosshaarlemmermeer.nl](https://www.autocrosshaarlemmermeer.nl/sponsor-overzicht) op één plek.
Wat je in de beheerpagina aanpast, verschijnt vanzelf op de website via drie embeds:

| Embed | Toont |
|---|---|
| `embed/carrousel.html` | Alle logo's in een doorlopende balk (ambassadeurs eerst, dan vrienden) |
| `embed/ambassadeurs.html` | De logo's van de **Ambassadeurs v/d Cross** |
| `embed/vrienden.html` | De logo's van de **Vrienden v/d Cross** |

Alles draait gratis op **GitHub Pages**. Logo's en de lijst (`data/sponsors.json`) staan in deze repository.

---

## 1. Eenmalig instellen

1. **Repository openbaar maken.** Op GitHub: *Settings → General → Danger Zone → Change visibility → Public*.
   (GitHub Pages is alleen gratis voor openbare repositories. Er staan alleen logo's in, geen geheimen.)
2. **GitHub Pages aanzetten.** *Settings → Pages → Build and deployment*:
   Source = *Deploy from a branch*, Branch = `main`, map = `/ (root)` → *Save*.
   Na een minuut staat de site op `https://bradleycodeert.github.io/ACSponsoren/`.
3. **Token maken voor de beheerder.** Ga naar
   [github.com/settings/personal-access-tokens/new](https://github.com/settings/personal-access-tokens/new) (fine-grained token):
   - *Repository access*: **Only select repositories** → `ACSponsoren`
   - *Permissions → Repository permissions → Contents*: **Read and write**
   - Kies een vervaldatum (bijvoorbeeld 1 jaar) en klik *Generate token*. Kopieer het token.

   Het token geeft alleen toegang tot deze repository. Iedere beheerder kan een eigen token maken
   (met een eigen GitHub-account dat *collaborator* is op de repository).

## 2. Beheerpagina gebruiken

Open **`https://bradleycodeert.github.io/ACSponsoren/admin/`** en vul bij *Verbinding* het token in
(eigenaar en repository worden automatisch ingevuld). Met *Onthouden op dit apparaat* hoef je dat maar één keer te doen.

- **Logo's toevoegen:** sleep één of meer bestanden in het uploadvak, vul naam en (optioneel) website in,
  kies *Ambassadeur* of *Vriend* en klik *Uploaden*. Grote afbeeldingen worden automatisch verkleind (max. 800×400).
- **Categorie wijzigen:** klik op *Ambassadeur* of *Vriend* onder het logo.
- **Volgorde:** met ↑ en ↓ schuif je een logo naar voren of naar achteren.
- **Bewerken (✎):** naam, website, categorie of ander logobestand.
- **Verwijderen (✕):** haalt het logo van de site en uit de repository.

Elke wijziging wordt direct opgeslagen. Na ongeveer een minuut staat ze op de website; rechtsboven verschijnt dan **Live ✓**.

Wil je eerst rondkijken zonder iets te veranderen? Open `admin/?demo`: dan blijft alles in je eigen browser.

## 3. Embeds op de Wix-site zetten

In de Wix-editor: **Toevoegen (+) → Insluiten → Een website insluiten** en plak de link.
(Of **Insluiten → HTML-code** en plak de iframe-code; die kun je kopiëren onderaan de beheerpagina.)

| Waar | Link | Advieshoogte in Wix |
|---|---|---|
| Carrousel bovenaan | `https://bradleycodeert.github.io/ACSponsoren/embed/carrousel.html?bg=ffffff` | 60–80 px |
| Ambassadeurs | `https://bradleycodeert.github.io/ACSponsoren/embed/ambassadeurs.html` | afhankelijk van het aantal logo's |
| Vrienden | `https://bradleycodeert.github.io/ACSponsoren/embed/vrienden.html` | afhankelijk van het aantal logo's |

Dit hoeft maar één keer: daarna past de inhoud zich vanzelf aan. Een Wix-embedvak heeft wel een vaste hoogte.
Komen er veel logo's bij, maak het vak dan hoger (anders verschijnt er een schuifbalk in het vak).

### Opties (achter de link plakken)

Combineer opties met `&`, bijvoorbeeld `carrousel.html?bg=ffffff&speed=30&height=50`.

| Optie | Voor | Betekenis | Standaard |
|---|---|---|---|
| `bg` | alle | achtergrondkleur: hexcode zonder `#` (bijv. `ffffff`) of `transparent` | transparant |
| `shuffle=1` | alle | willekeurige volgorde bij elke paginaweergave | uit |
| `links=0` | alle | logo's niet klikbaar maken | klikbaar als er een website is |
| `speed` | carrousel | snelheid in pixels per seconde | `40` |
| `height` | carrousel | hoogte van de logo's in pixels | `40` |
| `gap` | alle | ruimte tussen logo's in pixels | `48` / `16` |
| `direction=right` | carrousel | naar rechts laten lopen | links |
| `fade=0` | carrousel | geen vervaging aan de randen | aan |
| `pause=0` | carrousel | niet stoppen als de muis erop staat | stopt |
| `size` | raster | hoogte van een logokaart in pixels | `120` (ambassadeurs) / `80` (vrienden) |
| `ratio` | raster | breedte/hoogte-verhouding van een kaart | `1.8` |
| `card=0` | raster | zonder witte kaart achter het logo | met kaart |
| `align=left` | raster | links uitlijnen i.p.v. centreren | gecentreerd |
| `debug=1` | alle | toon een melding als er niets te laden valt | uit |

## Hoe het werkt

```
admin/            beheerpagina (alleen te gebruiken met een geldig token)
embed/            de drie embedpagina's
assets/embed.*    gedeelde code en opmaak van de embeds
data/sponsors.json  de lijst met sponsoren
logos/            de logobestanden
```

`data/sponsors.json` ziet er zo uit; de volgorde in de lijst is de volgorde op de site:

```json
{
  "updated": "2026-12-16T21:00:00.000Z",
  "sponsors": [
    { "id": "k3j9x0aq2m", "name": "Bouwbedrijf De Vries", "url": "https://www.devries.nl/",
      "category": "ambassadeur", "logo": "logos/bouwbedrijf-de-vries-58ah02.png" }
  ]
}
```

De beheerpagina praat rechtstreeks met de GitHub API vanuit de browser. Elke wijziging (logo's + lijst)
wordt één commit op `main`; GitHub Pages publiceert die automatisch. De embeds halen de lijst bij elke
paginaweergave vers op.

**Beveiliging:** het token wordt alleen in de browser van de beheerder bewaard. Gebruik een fine-grained
token met alleen *Contents: Read and write* op deze ene repository, en klik *Uitloggen* op een gedeelde computer.
Gelekt of kwijt? Trek het token in op GitHub en maak een nieuw.
