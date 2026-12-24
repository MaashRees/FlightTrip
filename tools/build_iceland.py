"""Construit web/src/data/islande.json, le modèle « Tour de l'Islande ».

Coordonnées : Wikipédia et OpenStreetMap. Photos : Wikimedia Commons, auteurs et licences vérifiés.

    python -m tools.build_iceland
"""

import json
from pathlib import Path

from api.cities import picture

OUT = Path(__file__).resolve().parent.parent / "web" / "src" / "data" / "islande.json"
JH, MF = ("Jakub Hałun, CC BY 4.0", "Martin Falbisoner, CC BY-SA 4.0")
DD, SY, GL = ("Diego Delso, CC BY-SA 4.0", "Syrio, CC BY-SA 4.0", "Giles Laurent, CC BY-SA 4.0")
JHS = "Jakub Hałun, CC BY-SA 4.0"

# (titre, ambiance, nuit, [(nom, lat, lng, note, fichier, crédit, option)])
STEPS = [
    ("Cercle d'Or", "Van récupéré, grandes courses, puis la faille de Þingvellir dans la lumière du soir.", "Camping Skjól", [
        ("Þingvellir", 64.2583, -21.1249, "La faille entre deux plaques, à parcourir à pied.", "Almannagjá gorge at Þingvellir National Park.jpg", "Olga Ernst, CC BY-SA 4.0"),
        ("Silfra", 64.2543, -21.1180, "Snorkeling dans une eau limpide à 2 °C.", "Cañón Silfra, Parque Nacional de Þingvellir, Suðurland, Islandia, 2014-08-16, DD 055.JPG", DD, True),
    ]),
    ("Cascades du sud", "La grosse journée : jets d'eau, cascades turquoise, déjeuner dans une serre.", "Camping de Vík", [
        ("Strokkur", 64.3129, -20.3010, "Un geyser qui jaillit toutes les 5 à 10 minutes.", None, None),
        ("Gullfoss", 64.3261, -20.1211, "La grande chute en deux paliers.", "Gullfoss, Suðurland, Islandia, 2014-08-16, DD 119.JPG", DD),
        ("Friðheimar", 64.1774, -20.4445, "Soupe de tomates au milieu des plants, sous serre. Table à réserver.", "Iceland - 2017-02-22 - Friðheimar Greenhouse - 3661.jpg", "Pierre-Selim Huard, CC BY 4.0"),
        ("Brúarfoss", 64.2642, -20.5158, "L'eau bleu vif du petit canyon.", "Brúarfoss, 2026 01.jpg", SY),
        ("Kerið", 64.0410, -20.8846, "Cratère rouge et son lac turquoise.", "Crater volcánico Kerið, Suðurland, Islandia, 2014-08-16, DD 151.jpg", DD),
        ("Seljalandsfoss", 63.6158, -19.9928, "On passe derrière la chute. Gljúfrabúi, sa voisine, se cache dans une faille.", "Seljalandsfoss Waterfall, Iceland, 20240720 1522 3138.jpg", JH),
        ("Skógafoss", 63.5297, -19.5139, "60 m de chute, arc-en-ciel si le soleil sort.", "Skógafoss July 2014.JPG", MF),
        ("Épave du DC-3", 63.4591, -19.3648, "La carcasse d'avion sur le sable noir de Sólheimasandur.", "Sólheimasandur Plane Wreck, South Iceland (37868592326) (3).jpg", "sikeri, CC BY 2.0"),
    ]),
    ("Sable noir et canyon", "Orgues basaltiques, macareux sur les falaises, canyon moussu et champ de lave.", "Camping de Skaftafell", [
        ("Reynisfjara", 63.4044, -19.0453, "Plage noire et colonnes de basalte. Ne jamais tourner le dos aux vagues.", "Reynisfjara and Reynisdrangar, Iceland.jpg", MF),
        ("Dyrhólaey", 63.3997, -19.1264, "L'arche de roche et les macareux en saison.", "Natural arch at Dyrhólaey, Iceland, 20240720 1026 2894.jpg", JH),
        ("Hjörleifshöfði", 63.4175, -18.7433, "Le rocher isolé et la grotte Yoda.", "Hjörleifshöfði (cropped).jpg", "Patrick Reijnders, CC BY-SA 4.0"),
        ("Eldhraun", 63.6999, -18.2675, "Mer de lave couverte d'une mousse épaisse.", "Eldhraun, summer 2024 07.jpg", "Hornstrandir1, CC BY-SA 4.0"),
        ("Fjaðrárgljúfur", 63.7713, -18.1719, "Le canyon vert qu'on longe par le haut.", "Fjaðrárgljúfur 03.jpg", SY),
        ("Svartifoss", 64.0277, -16.9752, "Cascade encadrée de colonnes noires.", "038 Svartifoss waterfall (Iceland) Photo by Giles Laurent.jpg", GL),
    ]),
    ("Journée glace", "Crampons aux pieds sur le glacier, puis les icebergs qui dérivent vers la mer.", "Camping de Höfn", [
        ("Randonnée sur glacier", 64.0166, -16.9672, "Sortie guidée au départ de Skaftafell, crampons fournis. À réserver.", None, None),
        ("Svínafellsjökull", 64.0199, -16.8235, "Langue de glacier crevassée, près de Skaftafell.", "Svínafellsjökull 01.jpg", SY),
        ("Jökulsárlón", 64.0703, -16.2117, "Les icebergs bleus, à voir du bord ou en bateau.", "037 Icebergs at Jökulsárlón (Iceland) Photo by Giles Laurent.jpg", GL),
        ("Diamond Beach", 64.0427, -16.1824, "Blocs de glace posés sur le sable noir.", "Jökusarlon Diamond Beach - 35443306746.jpg", "salomon10, CC BY 2.0"),
    ]),
    ("Kayak et Vestrahorn", "Pagayer entre les icebergs, puis la montagne en dents de scie au bord de la plage.", "Camping de Djúpivogur", [
        ("Kayak à Heinabergslón", 64.2982, -15.6805, "Sortie guidée sur une lagune glaciaire, au calme. À réserver.", "2022-05-28 13-21-39 Heinabergslón and Heinabergsjökull.jpg", "Hansueli Krapf, CC BY-SA 4.0"),
        ("Hoffell", 64.3970, -15.3371, "Petits bains chauds près du glacier.", "2022-05-28 18-07-40 Island - Hoffell 114.5.jpg", "Hansueli Krapf, CC BY-SA 4.0"),
        ("Vestrahorn et Stokksnes", 64.2440, -14.9672, "Les dunes noires et le reflet de la montagne.", "Vestrahorn and Stokksnes beach in Iceland.jpg", "Daniel Oberhaus, CC BY 4.0"),
    ]),
    ("Fjords de l'Est", "Route côtière lente, village coloré, bains flottants le soir.", "Camping d'Egilsstaðir", [
        ("Seyðisfjörður", 65.2631, -14.0089, "La rue arc-en-ciel et l'église bleue au fond du fjord.", "Seyðisfjörður church 1.jpg", "Saifunny, CC BY-SA 4.0"),
        ("Vök Baths", 65.3031, -14.4474, "Bassins chauds qui flottent sur le lac.", None, None),
    ]),
    ("Basalte et chutes du nord", "Colonnes de basalte, chute grondante, sol qui fume.", "Camping Vogar, Mývatn", [
        ("Stuðlagil", 65.1623, -15.3081, "Canyon de colonnes et rivière turquoise.", "Stuðlagil Canyon 2.jpg", "Maxim Bilovitskiy, CC BY 4.0"),
        ("Dettifoss", 65.8144, -16.3844, "Une chute grise et brute, parmi les plus puissantes d'Europe.", "Dettifoss Waterfall, Iceland, 20240716 1514 1598.jpg", JH),
        ("Hverir", 65.6411, -16.8091, "Fumerolles et boue qui bouillonne. Rester sur les chemins.", "Námafjall Hverir.jpg", "JavierOlivares, CC BY-SA 4.0"),
    ]),
    ("Mývatn et Akureyri", "La journée volcans : cratère, labyrinthe de lave, lagon face au lac.", "Camping Hamrar, Akureyri", [
        ("Hverfjall", 65.6019, -16.8822, "Une courte montée jusqu'au bord du cratère.", "Hverfjall July 2014.JPG", MF),
        ("Dimmuborgir", 65.5903, -16.8994, "Tours et arches de lave figée.", "Dimmuborgir lava field, Iceland, 20240716 1314 1462.jpg", JH),
        ("Bains de Mývatn", 65.6346, -16.8568, "Eau bleu laiteux, vue sur le lac.", "Myvatn Nature Baths by Bruce McAdam.jpg", "Bruce McAdam, CC BY-SA 2.0"),
        ("Goðafoss", 65.6828, -17.5506, "La chute des dieux, en fer à cheval.", "Goðafoss Waterfall, Iceland, 20240716 0921 1217.jpg", JH),
    ]),
    ("Longue route vers l'ouest", "Grosse journée de route, ponctuée par le rocher-dinosaure et la montagne la plus photographiée du pays.", "Camping de Grundarfjörður", [
        ("Hvítserkur", 65.6065, -20.6356, "Le rocher qui boit dans la mer.", "Hvítserkur Sea Stack, Northwestern Region, Iceland, 20240715 1137 0852.jpg", JH),
        ("Kirkjufell", 64.9262, -23.3123, "La montagne et ses petites cascades.", "Kirkjufell, Iceland, 20240714 1631 0713.jpg", JH),
    ]),
    ("Snæfellsnes et Blue Lagoon", "Plage de galets noirs, église noire, phoques, puis le lagon avant de rendre le van.", "Reykjavík", [
        ("Djúpalónssandur", 64.7521, -23.9032, "Galets noirs polis et restes d'une épave rouillée.", "Djúpalónssandur (14453228065).jpg", "Rob Oo, CC BY 2.0"),
        ("Lóndrangar", 64.7324, -23.7839, "Deux pitons de basalte face à l'océan.", "Lóndrangar, Iceland, 20230505 1307 5182.jpg", JHS),
        ("Búðakirkja", 64.8217, -23.3840, "La petite église noire au milieu de la lave.", "Black Church and Mountains 2021-10-04.jpg", "Eric Kilby, CC BY-SA 2.0"),
        ("Ytri Tunga", 64.8020, -23.0895, "Phoques sur les rochers à marée basse.", "Harbor seals, Ytri Tunga Beach, Iceland, 20240714 1218 1015.jpg", JH),
        ("Blue Lagoon", 63.8800, -22.4493, "Eau bleue laiteuse dans la lave. Créneau à réserver, ouverture à vérifier (éruptions voisines).", "Blue Lagoon Geothermal Spa, Grindavík, Iceland (37917013312).jpg", "sikeri, CC BY 2.0"),
    ]),
    ("Reykjavík", "Dernière matinée à pied dans la capitale.", "", [
        ("Hallgrímskirkja", 64.1418, -21.9268, "L'église en orgues de basalte et la vue d'en haut.", "Hallgrímskirkja, Reykjavík, Iceland, 20230506 1701 5380.jpg", JHS),
        ("Harpa et Sun Voyager", 64.1476, -21.9223, "La salle de verre et le bateau d'acier sur le front de mer.", "1990 zum 200-jährigen Jubiläum von Reykjavik wurde die Skulptur Solfar (Sonnenfahrt) enthüllt. 03.jpg", "Holger Uwe Schmitt, CC BY-SA 4.0"),
        ("Tunnel de lave Raufarhólshellir", 63.9397, -21.4008, "Une heure sous terre dans un tunnel de lave.", "Raufarhólshellir, Iceland, 20230502 1203 4152.jpg", JHS, True),
    ]),
]
ITEMS = [
    "Réserver le van ou la voiture", "Réserver le glacier, le kayak et le Blue Lagoon",
    "Vérifier l'ouverture des campings sur tjalda.is", "Vérifier les routes sur umferdin.is et la météo sur vedur.is",
    "Sous-vêtements thermiques et polaire", "Veste et pantalon imperméables", "Chaussures de randonnée imperméables",
    "Bonnet, gants et tour de cou", "Maillot de bain et serviette légère", "Masque de sommeil en été : il fait jour presque toute la nuit",
    "Chargeur 12 V pour le van",
]

fr = lambda text: text.replace("'", "’")
credits, steps = {}, []
for title, note, night, places in STEPS:
    rows = []
    for name, lat, lng, text, file, credit, *option in places:
        rows.append({"name": fr(name), "lat": lat, "lng": lng, "note": fr(text), "photo": picture(file) if file else None, "option": bool(option)})
        if file:
            credits[file] = credit
    steps.append({"title": fr(title), "days": 1, "note": fr(note), "night": fr(night), "places": rows})
OUT.write_text(json.dumps({
    "name": fr("Tour de l'Islande"), "people": 1, "start": None, "steps": steps,
    "items": [{"text": fr(t), "done": False} for t in ITEMS], "costs": [], "credits": credits,
}, ensure_ascii=False, indent=1), encoding="utf-8")
print(len(steps), "jours,", sum(len(s["places"]) for s in steps), "lieux")
