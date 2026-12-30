#!/usr/bin/env node
/**
 * Model 9.0 — build data/gw_category_ap_tg.json from CGWB GWRA-2025 (IN-GRES)
 * stressed-unit annexure, joined to data/mandals_ap_tg.geojson by normalised name.
 *
 * Unlisted AP/TG mandals default to Safe (GWRA-2025: 88.5% AP / 76.3% TG Safe).
 * Saline units from Annexure quality list are tagged Saline.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const MANDALS = path.join(ROOT, 'data', 'mandals_ap_tg.geojson');
const OUT = path.join(ROOT, 'data', 'gw_category_ap_tg.json');
const PUBLIC = path.join(ROOT, 'webapp', 'public', 'data', 'gw_category_ap_tg.json');

/** Normalise mandal / assessment-unit names for join. */
export function normName(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/\(c\)/g, '')
    .replace(/_+/g, ' ')
    .replace(/[^a-z0-9]+/g, '')
    .trim();
}

/**
 * Annexure unit → geoBoundaries ADM3 mandal name (spelling / rename aliases).
 * Used until AP Safe ≈ 88.5% and TG Safe ≈ 76.3% of CGWB 2025.
 */
export const MANDAL_ALIASES = [
  ['Gudi Palle', 'Gudupalle', 'Andhra Pradesh'],
  ['Achampeta', 'Atchampet', 'Andhra Pradesh'],
  ['Giddaluru', 'Giddalur', 'Andhra Pradesh'],
  ['Akiveedu', 'Akividu', 'Andhra Pradesh'],
  ['Bheemavaram', 'Bhimavaram', 'Andhra Pradesh'],
  ['Palakoderu', 'Palacoderu', 'Andhra Pradesh'],
  ['Mudinapalle', 'Mudinepalle', 'Andhra Pradesh'],
  ['Gudur (Krishna)', 'Gudur', 'Andhra Pradesh'],
  ['Chittoor Mandal', 'Chittoor', 'Andhra Pradesh'],
  ['Chunchupally', 'Chunchupalli', 'Telangana'],
  ['Bheemadevarapalle', 'Bheemadevarpalli', 'Telangana'],
  ['Maredpally', 'Marredpally', 'Telangana'],
  ['Golkonda', 'Golconda', 'Telangana'],
  ['Ammerpet', 'Ameerpet', 'Telangana'],
  ['Jangaon', 'Jangoan', 'Telangana'],
  ['Palvancha', 'Palvoncha', 'Telangana'],
  ['Bhiknur', 'Bhiknoor', 'Telangana'],
  ['Thirumalayapalem', 'Tirumalayapalem', 'Telangana'],
  ['Chinna_Chintha_Kunta', 'Chinnachintakunta', 'Telangana'],
  ['Devarkadara', 'Devarakadra', 'Telangana'],
  ['Tupran', 'Toopran', 'Telangana'],
  ['Medchel', 'Medchal', 'Telangana'],
  ['Bachpalle', 'Bachupally', 'Telangana'],
  ['Quthbullapur', 'Qutballapur', 'Telangana'],
  ['Chityala', 'Chityal', 'Telangana'],
  ['Chinthapalle', 'Chinthapally', 'Telangana'],
  ['Kattangoor', 'Kattangur', 'Telangana'],
  ['Jakranpalle', 'Jakranpally', 'Telangana'],
  ['Mortad', 'Morthad', 'Telangana'],
  ['Armur', 'Armoor', 'Telangana'],
  ['Thangallapalle', 'Thangallapalli', 'Telangana'],
  ['Konaraopeta', 'Konaraopet', 'Telangana'],
  ['Gambhiraopeta', 'Gambhiraopet', 'Telangana'],
  ['Yellareddypeta', 'Yellareddipet', 'Telangana'],
  ['Sirsilla', 'Sircilla', 'Telangana'],
  ['Talakondapalle', 'Thalakondapally', 'Telangana'],
  ['Patancheruvu', 'Patancheru', 'Telangana'],
  ['Ameenapur', 'Ameenpur', 'Telangana'],
  ['Cheriyal', 'Cherial', 'Telangana'],
  ['Komaravelly', 'Komuravelli', 'Telangana'],
  ['Thungathurthi', 'Thungaturthy', 'Telangana'],
  ['Mootakondur', 'Motakonduru', 'Telangana'],
  ['Rajapet', 'Rajapeta', 'Telangana'],
  ['Narayanapur', 'Narayanpur', 'Telangana'],
  ['Bhongiri', 'Bhongir', 'Telangana'],
  ['Addagudur', 'Adda Guduru', 'Telangana'],
  ['Turkapalle_M', 'Thurkapally', 'Telangana'],
  ['Nanganur', 'Nangnoor', 'Telangana'],
  ['Chowdergudem', 'Jilled Chowdergudem', 'Telangana'],
];

const CGWB_SAFE_TARGET = { 'Andhra Pradesh': 88.5, Telangana: 76.3 };

/**
 * Stressed assessment units from National Compilation GWRA-2025 Annexure IV(A)
 * (Over-exploited / Critical / Semi-critical) + saline list for AP coastal mandals.
 * Format: [state, district, unit, category]
 */
export const GWRA_2025_STRESSED = [
  // —— Andhra Pradesh ——
  ['Andhra Pradesh', 'Ananthapuramu', 'Narpala', 'Semi-critical'],
  ['Andhra Pradesh', 'Annamayya', 'Chinnamandem', 'Semi-critical'],
  ['Andhra Pradesh', 'Chittoor', 'Chittoor Mandal', 'Semi-critical'],
  ['Andhra Pradesh', 'Chittoor', 'Nindra', 'Critical'],
  ['Andhra Pradesh', 'Chittoor', 'Chowdepalle', 'Semi-critical'],
  ['Andhra Pradesh', 'Chittoor', 'Gudi Palle', 'Semi-critical'],
  ['Andhra Pradesh', 'Chittoor', 'Penumuru', 'Semi-critical'],
  ['Andhra Pradesh', 'Chittoor', 'Puthalapattu', 'Semi-critical'],
  ['Andhra Pradesh', 'East Godavari', 'Chagallu', 'Semi-critical'],
  ['Andhra Pradesh', 'East Godavari', 'Devarapalle', 'Semi-critical'],
  ['Andhra Pradesh', 'East Godavari', 'Rangampeta', 'Semi-critical'],
  ['Andhra Pradesh', 'East Godavari', 'Rajanagaram', 'Semi-critical'],
  ['Andhra Pradesh', 'East Godavari', 'Rajahmundry (Urban)', 'Semi-critical'],
  ['Andhra Pradesh', 'Palnadu', 'Achampeta', 'Semi-critical'],
  ['Andhra Pradesh', 'Palnadu', 'Bollapalle', 'Over-exploited'],
  ['Andhra Pradesh', 'Palnadu', 'Durgi', 'Over-exploited'],
  ['Andhra Pradesh', 'Palnadu', 'Veldurthi', 'Over-exploited'],
  ['Andhra Pradesh', 'Prakasam', 'Markapur', 'Semi-critical'],
  ['Andhra Pradesh', 'Prakasam', 'Racherla', 'Over-exploited'],
  ['Andhra Pradesh', 'Prakasam', 'Tripuranthakam', 'Semi-critical'],
  ['Andhra Pradesh', 'Prakasam', 'Pullalacheruvu', 'Over-exploited'],
  ['Andhra Pradesh', 'Prakasam', 'Yerragondapalem', 'Semi-critical'],
  ['Andhra Pradesh', 'Prakasam', 'Pedaaraveedu', 'Over-exploited'],
  ['Andhra Pradesh', 'Prakasam', 'Cumbum', 'Semi-critical'],
  ['Andhra Pradesh', 'Prakasam', 'Giddaluru', 'Semi-critical'],
  ['Andhra Pradesh', 'Sri Potti Sriramulu Nellore', 'Indukurpet', 'Semi-critical'],
  ['Andhra Pradesh', 'Sri Sathya Sai', 'Nambulipulikunta', 'Semi-critical'],
  ['Andhra Pradesh', 'Sri Sathya Sai', 'Agali', 'Critical'],
  ['Andhra Pradesh', 'Sri Sathya Sai', 'Tanakal', 'Over-exploited'],
  ['Andhra Pradesh', 'Sri Sathya Sai', 'Gudibanda', 'Semi-critical'],
  ['Andhra Pradesh', 'Sri Sathya Sai', 'Hindupur', 'Critical'],
  ['Andhra Pradesh', 'Sri Sathya Sai', 'Lepakshi', 'Semi-critical'],
  ['Andhra Pradesh', 'Sri Sathya Sai', 'Rolla', 'Over-exploited'],
  ['Andhra Pradesh', 'Sri Sathya Sai', 'Nallacheruvu', 'Semi-critical'],
  ['Andhra Pradesh', 'Sri Sathya Sai', 'Gandlapenta', 'Over-exploited'],
  ['Andhra Pradesh', 'Sri Sathya Sai', 'Amadagur', 'Semi-critical'],
  ['Andhra Pradesh', 'Srikakulam', 'Laveru', 'Over-exploited'],
  ['Andhra Pradesh', 'Srikakulam', 'Ranastalam', 'Semi-critical'],
  ['Andhra Pradesh', 'Visakhapatnam', 'Visakhapatnam Rural', 'Critical'],
  // Saline (coastal)
  ...[
    ['West Godavari', 'Akiveedu'], ['West Godavari', 'Undi'], ['West Godavari', 'Ganapavaram'],
    ['West Godavari', 'Palacole'], ['West Godavari', 'Veeravasaram'], ['West Godavari', 'Bheemavaram'],
    ['West Godavari', 'Kalla'], ['West Godavari', 'Mogalthur'], ['West Godavari', 'Narasapuram'],
    ['West Godavari', 'Palakoderu'], ['West Godavari', 'Pentapadu'], ['West Godavari', 'Poduru'],
    ['West Godavari', 'Yelamanchili'],
    ['Eluru', 'Kaikalur'], ['Eluru', 'Kalidindi'], ['Eluru', 'Mandavalli'], ['Eluru', 'Mudinapalle'],
    ['Eluru', 'Nidamarru'],
    ['Bapatla', 'Karamchedu'],
    ['Guntur', 'Pedanandipadu'], ['Guntur', 'Vatticherukuru'],
    ['Kakinada', 'Karapa'], ['Kakinada', 'Thallarevu'],
    ['Konaseema', 'Allavaram'], ['Konaseema', 'I Polavaram'], ['Konaseema', 'Katrenikona'],
    ['Konaseema', 'Malikipuram'], ['Konaseema', 'Mamidikuduru'], ['Konaseema', 'Sakhinetipalle'],
    ['Konaseema', 'Uppalaguptam'],
    ['Krishna', 'Bantumilli'], ['Krishna', 'Gudlavalleru'], ['Krishna', 'Gudur (Krishna)'],
    ['Krishna', 'Koduru'], ['Krishna', 'Kruthivennu'], ['Krishna', 'Machilipatnam'],
    ['Krishna', 'Nagayalanka'], ['Krishna', 'Nandivada'], ['Krishna', 'Pedana'],
  ].map(([d, u]) => ['Andhra Pradesh', d, u, 'Saline']),

  // —— Telangana —— (columns in annexure: SC | Critical | OE; parsed from GWRA-2025 IV(A))
  ['Telangana', 'Adilabad', 'Mavala', 'Semi-critical'],
  ['Telangana', 'Adilabad', 'Adilabad Urban', 'Critical'],
  ['Telangana', 'Bhadradri Kothagudem', 'Sujathanagar', 'Semi-critical'],
  ['Telangana', 'Bhadradri Kothagudem', 'Chunchupally', 'Semi-critical'],
  ['Telangana', 'Bhadradri Kothagudem', 'Chandrugonda', 'Semi-critical'],
  ['Telangana', 'Bhadradri Kothagudem', 'Kothagudem', 'Semi-critical'],
  ['Telangana', 'Hanumakonda', 'Velair', 'Semi-critical'],
  ['Telangana', 'Hanumakonda', 'Dharmasagar', 'Semi-critical'],
  ['Telangana', 'Hanumakonda', 'Bheemadevarapalle', 'Semi-critical'],
  ['Telangana', 'Hyderabad', 'Tirumalgiri', 'Semi-critical'],
  ['Telangana', 'Hyderabad', 'Maredpally', 'Critical'],
  ['Telangana', 'Hyderabad', 'Charminar', 'Over-exploited'],
  ['Telangana', 'Hyderabad', 'Bandlaguda', 'Critical'],
  ['Telangana', 'Hyderabad', 'Amberpet', 'Over-exploited'],
  ['Telangana', 'Hyderabad', 'Bahadurpura', 'Critical'],
  ['Telangana', 'Hyderabad', 'Golkonda', 'Over-exploited'],
  ['Telangana', 'Hyderabad', 'Musheerabad', 'Critical'],
  ['Telangana', 'Hyderabad', 'Asifnagar', 'Over-exploited'],
  ['Telangana', 'Hyderabad', 'Nampally', 'Critical'],
  ['Telangana', 'Hyderabad', 'Saidabad', 'Over-exploited'],
  ['Telangana', 'Hyderabad', 'Shaikpet', 'Critical'],
  ['Telangana', 'Hyderabad', 'Khairatabad', 'Over-exploited'],
  ['Telangana', 'Hyderabad', 'Secunderabad', 'Critical'],
  ['Telangana', 'Hyderabad', 'Ammerpet', 'Over-exploited'],
  ['Telangana', 'Hyderabad', 'Himayatnagar', 'Over-exploited'],
  ['Telangana', 'Jangaon', 'Kodakandla', 'Semi-critical'],
  ['Telangana', 'Jangaon', 'Jangaon', 'Critical'],
  ['Telangana', 'Jogulamba Gadwal', 'Kaloor_Timmanadoddi', 'Semi-critical'],
  ['Telangana', 'Kamareddy', 'Kamareddy', 'Semi-critical'],
  ['Telangana', 'Kamareddy', 'Palvancha', 'Semi-critical'],
  ['Telangana', 'Kamareddy', 'Bibipet', 'Semi-critical'],
  ['Telangana', 'Kamareddy', 'Bhiknur', 'Semi-critical'],
  ['Telangana', 'Karimnagar', 'Gangadhara', 'Semi-critical'],
  ['Telangana', 'Karimnagar', 'Ramadugu', 'Semi-critical'],
  ['Telangana', 'Khammam', 'Singareni', 'Semi-critical'],
  ['Telangana', 'Khammam', 'Raghunadhapalem', 'Critical'],
  ['Telangana', 'Khammam', 'Vemsoor', 'Semi-critical'],
  ['Telangana', 'Khammam', 'Thirumalayapalem', 'Semi-critical'],
  ['Telangana', 'Mahabubabad', 'Peddavangara', 'Semi-critical'],
  ['Telangana', 'Mahabubabad', 'Danthalapalle', 'Semi-critical'],
  ['Telangana', 'Mahabubabad', 'Garla', 'Semi-critical'],
  ['Telangana', 'Mahabubnagar', 'Rajapur', 'Semi-critical'],
  ['Telangana', 'Mahabubnagar', 'Balanagar', 'Critical'],
  ['Telangana', 'Mahabubnagar', 'Hanwada', 'Semi-critical'],
  ['Telangana', 'Mahabubnagar', 'Midjil', 'Semi-critical'],
  ['Telangana', 'Mahabubnagar', 'Nawabpet', 'Semi-critical'],
  ['Telangana', 'Mahabubnagar', 'Mohammadabad', 'Semi-critical'],
  ['Telangana', 'Mahabubnagar', 'Chinna_Chintha_Kunta', 'Semi-critical'],
  ['Telangana', 'Mahabubnagar', 'Devarkadara', 'Semi-critical'],
  ['Telangana', 'Mahabubnagar', 'Koilkonda', 'Semi-critical'],
  ['Telangana', 'Mahabubnagar', 'Addakal', 'Semi-critical'],
  ['Telangana', 'Mahabubnagar', 'Jadcherla', 'Semi-critical'],
  ['Telangana', 'Mahabubnagar', 'Mahabubnagar_Urban', 'Semi-critical'],
  ['Telangana', 'Mahabubnagar', 'Musapet', 'Semi-critical'],
  ['Telangana', 'Mahabubnagar', 'Gandeed', 'Semi-critical'],
  ['Telangana', 'Mahabubnagar', 'Bhoothpur', 'Semi-critical'],
  ['Telangana', 'Medak', 'Ramayampet', 'Semi-critical'],
  ['Telangana', 'Medak', 'Tupran', 'Critical'],
  ['Telangana', 'Medak', 'Medak', 'Semi-critical'],
  ['Telangana', 'Medak', 'Nizampet', 'Critical'],
  ['Telangana', 'Medak', 'Narsingi', 'Semi-critical'],
  ['Telangana', 'Medak', 'Tekmal', 'Semi-critical'],
  ['Telangana', 'Medak', 'Shankarampet_R', 'Semi-critical'],
  ['Telangana', 'Medak', 'Manoharabad', 'Semi-critical'],
  ['Telangana', 'Medak', 'Narsapur', 'Semi-critical'],
  ['Telangana', 'Medak', 'Masaipet', 'Semi-critical'],
  ['Telangana', 'Medak', 'Shankarampet_A', 'Semi-critical'],
  ['Telangana', 'Medak', 'Chegunta', 'Semi-critical'],
  ['Telangana', 'Medchal Malkajgiri', 'Alwal', 'Semi-critical'],
  ['Telangana', 'Medchal Malkajgiri', 'Muduchinthalapally', 'Critical'],
  ['Telangana', 'Medchal Malkajgiri', 'Balanagar', 'Over-exploited'],
  ['Telangana', 'Medchal Malkajgiri', 'Medchel', 'Semi-critical'],
  ['Telangana', 'Medchal Malkajgiri', 'Keesara', 'Critical'],
  ['Telangana', 'Medchal Malkajgiri', 'Kukatpally', 'Over-exploited'],
  ['Telangana', 'Medchal Malkajgiri', 'Ghatkesar', 'Semi-critical'],
  ['Telangana', 'Medchal Malkajgiri', 'Bachpalle', 'Over-exploited'],
  ['Telangana', 'Medchal Malkajgiri', 'Quthbullapur', 'Over-exploited'],
  ['Telangana', 'Medchal Malkajgiri', 'Malkajgiri', 'Over-exploited'],
  ['Telangana', 'Nagarkurnool', 'Veldanda', 'Semi-critical'],
  ['Telangana', 'Nalgonda', 'Nalgonda', 'Semi-critical'],
  ['Telangana', 'Nalgonda', 'Chityala', 'Critical'],
  ['Telangana', 'Nalgonda', 'Munugode', 'Over-exploited'],
  ['Telangana', 'Nalgonda', 'Chandur', 'Semi-critical'],
  ['Telangana', 'Nalgonda', 'Chinthapalle', 'Semi-critical'],
  ['Telangana', 'Nalgonda', 'Kattangoor', 'Semi-critical'],
  ['Telangana', 'Nizamabad', 'Jakranpalle', 'Semi-critical'],
  ['Telangana', 'Nizamabad', 'Nizamabad_South', 'Critical'],
  ['Telangana', 'Nizamabad', 'Aloor', 'Semi-critical'],
  ['Telangana', 'Nizamabad', 'Bheemgal', 'Semi-critical'],
  ['Telangana', 'Nizamabad', 'Mortad', 'Semi-critical'],
  ['Telangana', 'Nizamabad', 'Armur', 'Semi-critical'],
  ['Telangana', 'Rajanna Siricilla', 'Thangallapalle', 'Semi-critical'],
  ['Telangana', 'Rajanna Siricilla', 'Mustabad', 'Semi-critical'],
  ['Telangana', 'Rajanna Siricilla', 'Konaraopeta', 'Semi-critical'],
  ['Telangana', 'Rajanna Siricilla', 'Gambhiraopeta', 'Semi-critical'],
  ['Telangana', 'Rajanna Siricilla', 'Yellareddypeta', 'Semi-critical'],
  ['Telangana', 'Rajanna Siricilla', 'Rudrangi', 'Semi-critical'],
  ['Telangana', 'Rajanna Siricilla', 'Sirsilla', 'Semi-critical'],
  ['Telangana', 'Rajanna Siricilla', 'Chandurthi', 'Semi-critical'],
  ['Telangana', 'Rangareddy', 'Amangal', 'Semi-critical'],
  ['Telangana', 'Rangareddy', 'Chowdergudem', 'Critical'],
  ['Telangana', 'Rangareddy', 'Ibrahimpatnam', 'Semi-critical'],
  ['Telangana', 'Rangareddy', 'Hayathnagar', 'Critical'],
  ['Telangana', 'Rangareddy', 'Chevella', 'Semi-critical'],
  ['Telangana', 'Rangareddy', 'Serilingampally', 'Critical'],
  ['Telangana', 'Rangareddy', 'Kondurg', 'Semi-critical'],
  ['Telangana', 'Rangareddy', 'Saroornagar', 'Critical'],
  ['Telangana', 'Rangareddy', 'Talakondapalle', 'Semi-critical'],
  ['Telangana', 'Rangareddy', 'Kothur', 'Semi-critical'],
  ['Telangana', 'Rangareddy', 'Moinabad', 'Semi-critical'],
  ['Telangana', 'Rangareddy', 'Kandukur', 'Semi-critical'],
  ['Telangana', 'Rangareddy', 'Rajendranagar', 'Semi-critical'],
  ['Telangana', 'Sangareddy', 'Kandi', 'Semi-critical'],
  ['Telangana', 'Sangareddy', 'Patancheruvu', 'Critical'],
  ['Telangana', 'Sangareddy', 'Sangareddy', 'Semi-critical'],
  ['Telangana', 'Sangareddy', 'Jharasangam', 'Semi-critical'],
  ['Telangana', 'Sangareddy', 'Ameenapur', 'Semi-critical'],
  ['Telangana', 'Sangareddy', 'Zahirabad', 'Semi-critical'],
  ['Telangana', 'Siddipet', 'Akbarpet-Bhoompally', 'Semi-critical'],
  ['Telangana', 'Siddipet', 'Kukunoorpally', 'Semi-critical'],
  ['Telangana', 'Siddipet', 'Chinnakodur', 'Semi-critical'],
  ['Telangana', 'Siddipet', 'Cheriyal', 'Semi-critical'],
  ['Telangana', 'Siddipet', 'Markook', 'Semi-critical'],
  ['Telangana', 'Siddipet', 'Komaravelly', 'Semi-critical'],
  ['Telangana', 'Siddipet', 'Nanganur', 'Semi-critical'],
  ['Telangana', 'Siddipet', 'Siddipet_Urban', 'Semi-critical'],
  ['Telangana', 'Siddipet', 'Koheda', 'Semi-critical'],
  ['Telangana', 'Siddipet', 'Mirdoddi', 'Semi-critical'],
  ['Telangana', 'Siddipet', 'Wargal', 'Semi-critical'],
  ['Telangana', 'Siddipet', 'Mulug', 'Semi-critical'],
  ['Telangana', 'Siddipet', 'Maddur', 'Semi-critical'],
  ['Telangana', 'Siddipet', 'Doultabad', 'Semi-critical'],
  ['Telangana', 'Siddipet', 'Dhoolmitta', 'Semi-critical'],
  ['Telangana', 'Suryapet', 'Thungathurthi', 'Semi-critical'],
  ['Telangana', 'Vikarabad', 'Dudyal', 'Semi-critical'],
  ['Telangana', 'Yadadri Bhuvanagiri', 'Mothkur', 'Semi-critical'],
  ['Telangana', 'Yadadri Bhuvanagiri', 'Mootakondur', 'Critical'],
  ['Telangana', 'Yadadri Bhuvanagiri', 'Atmakur_M', 'Over-exploited'],
  ['Telangana', 'Yadadri Bhuvanagiri', 'Turkapalle_M', 'Semi-critical'],
  ['Telangana', 'Yadadri Bhuvanagiri', 'Rajapet', 'Critical'],
  ['Telangana', 'Yadadri Bhuvanagiri', 'Narayanapur', 'Over-exploited'],
  ['Telangana', 'Yadadri Bhuvanagiri', 'Bhongiri', 'Semi-critical'],
  ['Telangana', 'Yadadri Bhuvanagiri', 'Alair', 'Critical'],
  ['Telangana', 'Yadadri Bhuvanagiri', 'Addagudur', 'Semi-critical'],
  ['Telangana', 'Yadadri Bhuvanagiri', 'Bommalaramaram', 'Semi-critical'],
  ['Telangana', 'Yadadri Bhuvanagiri', 'Choutuppal', 'Semi-critical'],
  ['Telangana', 'Yadadri Bhuvanagiri', 'Gundala', 'Semi-critical'],
];

function buildStressedIndex() {
  const byKey = new Map();
  for (const [state, district, unit, category] of GWRA_2025_STRESSED) {
    const row = { state, district, unit, category, key: normName(unit) };
    byKey.set(`${normName(state)}|${row.key}`, row);
    // Also index without state for fallback name match within AP/TG set.
    if (!byKey.has(row.key)) byKey.set(row.key, row);
  }
  // Alias: index geoBoundaries mandal name → annexure row
  for (const [annexure, mandal, state] of MANDAL_ALIASES) {
    const row = byKey.get(`${normName(state)}|${normName(annexure)}`)
      || byKey.get(normName(annexure));
    if (!row) continue;
    const aliased = { ...row, unit: annexure, aliasOf: annexure, key: normName(mandal) };
    byKey.set(`${normName(state)}|${normName(mandal)}`, aliased);
    if (!byKey.has(normName(mandal))) byKey.set(normName(mandal), aliased);
  }
  return byKey;
}

export function categoryForMandal(mandal, state, index = buildStressedIndex()) {
  const k1 = `${normName(state)}|${normName(mandal)}`;
  const hit = index.get(k1) || index.get(normName(mandal));
  if (hit && (!state || normName(hit.state) === normName(state) || !index.has(k1))) {
    // Prefer state-scoped hit when both exist.
    const scoped = index.get(k1) || hit;
    if (state && normName(scoped.state) !== normName(state) && index.has(k1) === false) {
      // name collision across states — leave Safe unless state matches
      if (normName(hit.state) !== normName(state)) {
        return { category: 'Safe', match: 'default', listed: false };
      }
    }
    return {
      category: scoped.category,
      district: scoped.district,
      match: scoped.aliasOf ? 'alias' : 'annexure',
      unit: scoped.unit,
      listed: true,
    };
  }
  // Unlisted mandal: Safe default, but flag so UI can say "not listed — verify".
  return { category: 'Safe', match: 'default', listed: false };
}

/** Annexure units that did not join any mandal polygon (after aliases). */
export function unmatchedAnnexureUnits(mandals, index = buildStressedIndex()) {
  const matched = new Set();
  for (const f of mandals.features || []) {
    const c = categoryForMandal(f.properties.name, f.properties.state, index);
    if (c.match === 'annexure' || c.match === 'alias') {
      matched.add(`${normName(f.properties.state)}|${normName(c.unit)}`);
    }
  }
  const out = [];
  for (const [state, district, unit, category] of GWRA_2025_STRESSED) {
    if (!matched.has(`${normName(state)}|${normName(unit)}`)) {
      out.push({ state, district, unit, category });
    }
  }
  return out;
}

/** Point-in-polygon helper for runtime lookups. */
export function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
    const intersect = ((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi + 0.0) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInFeature(lon, lat, feature) {
  const geom = feature.geometry;
  const polys = geom.type === 'Polygon' ? [geom.coordinates]
    : geom.type === 'MultiPolygon' ? geom.coordinates : [];
  for (const poly of polys) {
    if (!pointInRing(lon, lat, poly[0])) continue;
    let hole = false;
    for (let h = 1; h < poly.length; h++) if (pointInRing(lon, lat, poly[h])) hole = true;
    if (!hole) return true;
  }
  return false;
}

function main() {
  if (!fs.existsSync(MANDALS)) {
    console.error('Missing', MANDALS, '— filter geoBoundaries ADM3 to AP+TG first.');
    process.exit(1);
  }
  const mandals = JSON.parse(fs.readFileSync(MANDALS, 'utf8'));
  const index = buildStressedIndex();
  const units = [];
  const counts = { Safe: 0, 'Semi-critical': 0, Critical: 0, 'Over-exploited': 0, Saline: 0 };

  for (const f of mandals.features) {
    const name = f.properties.name;
    const state = f.properties.state;
    const cat = categoryForMandal(name, state, index);
    counts[cat.category] = (counts[cat.category] || 0) + 1;
    // bbox for fast reject
    let minLon = Infinity, minLat = Infinity, maxLon = -Infinity, maxLat = -Infinity;
    const walk = coords => {
      if (typeof coords[0] === 'number') {
        minLon = Math.min(minLon, coords[0]); maxLon = Math.max(maxLon, coords[0]);
        minLat = Math.min(minLat, coords[1]); maxLat = Math.max(maxLat, coords[1]);
      } else for (const c of coords) walk(c);
    };
    walk(f.geometry.coordinates);
    units.push({
      mandal: name,
      state,
      district: cat.district || null,
      category: cat.category,
      match: cat.match,
      listed: cat.listed !== false,
      annexure_unit: cat.unit || null,
      shapeID: f.properties.shapeID,
      bbox: [minLon, minLat, maxLon, maxLat],
    });
  }

  const unmatched = unmatchedAnnexureUnits(mandals, index);
  for (const u of unmatched) {
    console.warn(`UNMATCHED annexure unit: ${u.state} | ${u.district} | ${u.unit} | ${u.category}`);
  }

  const byState = {};
  for (const u of units) {
    byState[u.state] ||= { n: 0, Safe: 0 };
    byState[u.state].n += 1;
    if (u.category === 'Safe') byState[u.state].Safe += 1;
  }
  for (const [st, c] of Object.entries(byState)) {
    const pct = 100 * c.Safe / c.n;
    const target = CGWB_SAFE_TARGET[st];
    console.log(`Safe share ${st}: ${pct.toFixed(2)}% (target ${target}%, Δ ${(pct - target).toFixed(2)})`);
  }

  const payload = {
    asOf: '2025',
    source: 'CGWB Dynamic Ground Water Resources of India 2025 (IN-GRES / National Compilation Annexure IV(A))',
    source_url: 'https://cgwb.gov.in/en/ground-water-resource-assessment-0',
    mandals_file: 'data/mandals_ap_tg.geojson',
    note: 'Stressed units from Annexure IV(A) + alias table; remaining AP/TG mandals default Safe (not listed — verify). Join at runtime by point-in-polygon on mandals_ap_tg.geojson.',
    safe_targets: CGWB_SAFE_TARGET,
    aliases: MANDAL_ALIASES.map(([annexure, mandal, state]) => ({ annexure, mandal, state })),
    unmatched_annexure: unmatched,
    counts,
    units,
  };

  fs.writeFileSync(OUT, JSON.stringify(payload, null, 2));
  fs.mkdirSync(path.dirname(PUBLIC), { recursive: true });
  fs.writeFileSync(PUBLIC, JSON.stringify(payload));
  console.log('Wrote', OUT, counts, 'units', units.length, 'unmatched', unmatched.length);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();
