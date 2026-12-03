# Nieuwjaars Hister Bingo – S.V. Olyphia

Mobiele testversie voor een live muziekbingo met 50–100 deelnemers.

## Schermen

- `/` – deelnemer (mobile-first)
- `/?view=host` – quizmaster
- `/?view=screen` – presentatie/beamer
- `/health` – eenvoudige statuscontrole

## Spelverloop

1. De quizmaster haalt optioneel het huidige nummer uit Spotify op en controleert artiest, titel, jaar en uitvoering.
2. De quizmaster kiest met kleurknoppen de categorie en kiest Beginner of Expert.
3. Tijdens de antwoordfase verdwijnt de bingokaart op de telefoon. De deelnemer krijgt 30 seconden en een schermvullend antwoordscherm.
4. Het presentatiescherm toont daarna het juiste antwoord en de aantallen goed, fout en niet geantwoord.
5. Spelers met een goed antwoord krijgen 30 seconden om één vakje van de juiste kleur aan te kruisen.
6. Een aangekruist vakje kan niet worden teruggedraaid. Een ongebruikte kans vervalt.
7. De server controleert de bingo.

## Originele kleurcategorieën

| Kleur | Beginner | Expert |
|---|---|---|
| Groen | Groep of solo | Titel |
| Roze | Vóór of na 2000 | Exact jaar |
| Geel | Jaar ±4 | Artiest |
| Paars | Decennium | Decennium |
| Blauw | Jaar ±2 | Jaar ±3 |

## Lokaal starten

```bash
npm install
HOST_PIN="kies-een-geheime-code" npm start
```

Open daarna `http://localhost:3000`.

## Render

- Language: Node
- Build command: `npm install`
- Start command: `npm start`
- Environment variable: `HOST_PIN` met een geheime code
- Health check path: `/health`

Render bouwt automatisch opnieuw wanneer wijzigingen naar de gekoppelde GitHub-repository worden gepusht.

## Spotify koppelen

De koppeling gebruikt Spotify-aanmelding met PKCE; er is geen Client Secret in deze app nodig.

1. Maak in het Spotify Developer Dashboard een app.
2. Voeg als Redirect URI toe: `https://<jouw-render-adres>/?view=host&spotify=callback`.
3. Vul de Client ID in op het quizmasterscherm en klik **Verbind Spotify**.
4. Start een nummer in Spotify en klik **Haal huidig nummer op**.
5. Controleer het jaar. Spotify kan het jaar van een heruitgave of verzamelalbum tonen.

Zonder Spotify kan de quizmaster de gegevens handmatig invullen of een testnummer gebruiken.

## Testen

```bash
npm test
npm run check
```

## Belangrijke beperking van deze test

De spelstatus wordt in het servergeheugen bewaard. Bij een herstart van de gratis Render-server gaan deelnemers, kaarten en de actieve ronde verloren. Voeg blijvende opslag toe vóór de echte avond.
