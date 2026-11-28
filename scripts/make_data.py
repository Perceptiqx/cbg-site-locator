"""Build the station dataset for the AP-TG CBG offtake map."""
import csv, io, json, math

# ---------------- Megha City Gas (MCGDPL public GIS, mcgdplgis.com, pulled 28 Nov 2026) ----------------
MEGHA_CNG = {
"Krishna (AP) 5.06": """Sriram Petroleum & Co,2,OPERATIONAL,KRISHNA,16.88944575,80.14893498
Madurai meenakshi agncies,2,OPERATIONAL,KRISHNA,16.42067609,81.0019483
Sri Ravi Durga Agencies,2,OPERATIONAL,KRISHNA,16.436886,80.765018
Sri balaji Bharat filling station,2,OPERATIONAL,KRISHNA,16.78277722,80.28043846
BP-Ibrahimpatnam,2,OPERATIONAL,KRISHNA,16.600111,80.511611
Kiranya filling station,2,OPERATIONAL,KRISHNA,16.44761146,80.68750486
Sha Gulabchand jivavat & co,2,OPERATIONAL,KRISHNA,16.42830302,81.01901482
Sai Roadways,2,OPERATIONAL,KRISHNA,16.60342976,80.50135801
Sri Balaji tractor service station,1,OPERATIONAL,KRISHNA,16.54796362,80.81700838
Rahaman fuels station,2,OPERATIONAL,KRISHNA,16.33494762,80.91869998
HPCL COCO,2,OPERATIONAL,KRISHNA,16.42918306,80.77248451
Siva subramanyeswara Agencies,2,OPERATIONAL,KRISHNA,16.24657364,81.14443855
Pavan siva sai Filling Station,2,OPERATIONAL,KRISHNA,16.63227589,80.95531776
Akshaya filling station,1,OPERATIONAL,KRISHNA,16.76142703,80.8583145
Maruthi filling station,1,OPERATIONAL,KRISHNA,16.55290157,80.61751737
DBS Vijayawada Bus stand,2,OPERATIONAL,KRISHNA,16.50771823,80.61226019
Dolphin Auto Service Station,2,OPERATIONAL,KRISHNA,16.38440434,80.82461433
BP PARITALA,2,OPERATIONAL,KRISHNA,16.6415067,80.43021517
SAI VENKATA KRISHNA FLG STN,2,OPERATIONAL,KRISHNA,16.75610109,80.64851019
Kanchi Seetharamaiah & Sons,2,OPERATIONAL,KRISHNA,17.10118051,80.61491481
Sri sai Durga Servicing station Pamarru,2,OPERATIONAL,KRISHNA,16.32583934,80.95200321
Gowri filling station,2,OPERATIONAL,KRISHNA,16.4447754,80.75301806
The krishna district lorry owners association,1,OPERATIONAL,KRISHNA,16.5111281,80.73220461
sankar filling station,2,CNG_EQUIPMENT_WIP,KRISHNA,16.89549068,80.12602974
Surya & sons filling station,2,PROPOSED,KRISHNA,16.12268305,80.9453564
HPCL COCO (2),2,OPERATIONAL,KRISHNA,16.69308378,80.37291391
IOCL NRO,2,PROPOSED,KRISHNA,16.53454724,80.6773357
HPCL NRO,1,CIVIL_WIP,KRISHNA,16.53004228,80.78783198
SRI SAI GREEN FUEL AGENCIES-DODO,2,OPERATIONAL,KRISHNA,16.16979491,81.12132423
Unnamed proposed site,2,PROPOSED,KRISHNA,16.3710679,80.83911024
Himaja filling Station (DODO),1,OPERATIONAL,KRISHNA,16.55140795,80.61715011
Indrakiladri Energy Station,1,OPERATIONAL,KRISHNA,16.57400439,80.73434473
Kanuru DBS,DBS,OPERATIONAL,KRISHNA,16.48453185,80.68515377
DODO - Hayagriva filling station,DBS,PROPOSED,KRISHNA,16.51311111,80.75261111
Sanjana FS,DBS,PROPOSED,KRISHNA,16.65141667,80.56391667
DODO - Thrimaan Filling Station,Online,PROPOSED,KRISHNA,16.45336111,80.74222222
GRS Filling Station,DBS,PROPOSED,KRISHNA,16.95055556,80.79097222
DODO - Sri Sai Green Fuel Agencies,DBS,PROPOSED,KRISHNA,16.18936111,81.14730556""",
"Khammam-Bhadradri (TG) 9.68": """Ragavendra Filling Station,2,OPERATIONAL,KHAMMAM,17.25130917,80.16501437
TSRTC Kothagudem Fuel Outlet,2,OPERATIONAL,BHADRADRI KOTHAGUDEM,17.54832017,80.61409817
M/s. Vani Auto Service,2,OPERATIONAL,BHADRADRI KOTHAGUDEM,17.67215052,80.89011948
Divya Lakshmi Ganapathi filling station,2,OPERATIONAL,KHAMMAM,17.26416551,80.14623501
Nava Durga Auto fills,2,OPERATIONAL,KHAMMAM,17.25732962,80.11932797
Sri Venkateshwar Filling Station,2,OPERATIONAL,BHADRADRI KOTHAGUDEM,17.58861639,80.68347351
Prashanthi Filling Station,2,OPERATIONAL,KHAMMAM,17.25030471,80.13605782
Sri Sai Filling Station (Madhira),2,OPERATIONAL,KHAMMAM,16.91529706,80.36614446
Janapriya filling station,2,OPERATIONAL,BHADRADRI KOTHAGUDEM,17.58438841,80.32965485
Sona Filling Station Khammam,1,OPERATIONAL,KHAMMAM,17.23512186,80.13637543
SR Filling station,2,OPERATIONAL,BHADRADRI KOTHAGUDEM,17.53119909,80.60343231
Shri Balaji Filling Station (DODO),2,OPERATIONAL,KHAMMAM,17.21593704,80.11729956
Amrutha Filling Station,2,PROPOSED,BHADRADRI KOTHAGUDEM,17.938175,80.818954
Maruthi Filling Station,2,PROPOSED,BHADRADRI KOTHAGUDEM,17.235256,81.126585
Lakshmi Srinivasa filling Station,Online,PROPOSED,SURYAPET,16.985219,79.969171
Gayathri Filling Station,DBS,PROPOSED,BHADRADRI KOTHAGUDEM,17.20664059,80.84359708
Stambhadri Police Welfare Filling Station,DBS,PROPOSED,KHAMMAM,17.21840029,80.30085125
NRO,DBS,PROPOSED,KHAMMAM,17.162207,80.484286""",
"Nalgonda-Suryapet-Yadadri (TG) 9.73": """M/s. Hitech Filling Station,2,OPERATIONAL,NALGONDA,16.96287816,78.72783316
M/s. Sundaraiah Son's Filling Station,2,OPERATIONAL,NALGONDA,17.16263123,79.32644661
M/s. Neethu Petrofills,2,OPERATIONAL,SURYAPET,17.14938175,79.57728496
M/s Highway petroplaza,2,OPERATIONAL,NALGONDA,17.02118041,79.37879217
M/s. Shiva Sai Filling Station,2,OPERATIONAL,NALGONDA,17.15741703,79.458207
M/s. Satya Sai Filling Station,2,OPERATIONAL,NALGONDA,17.22593552,79.13738184
M/s. Manohara Filling Station,2,OPERATIONAL,YADADRI BHUVANAGIRI,17.46922806,78.76370743
M/s. Sri Hari Filling Station,2,OPERATIONAL,NALGONDA,16.85842399,79.57920428
M/s. SLNS Filing Station,2,OPERATIONAL,YADADRI BHUVANAGIRI,17.52708442,78.92707821
M/s. Sai Ram Filling Station,2,OPERATIONAL,YADADRI BHUVANAGIRI,17.26480328,78.83426836
M/s. Elvee Petroplaza,2,OPERATIONAL,YADADRI BHUVANAGIRI,17.29258074,78.75143919
M/s. Kamala Filling Station,2,OPERATIONAL,NALGONDA,16.71344545,78.9884267
M/s. Sri Venkateshwara Swamy Filling Station,2,OPERATIONAL,SURYAPET,16.98214132,80.00353966
M/s. TS Agro Karshak FS,2,OPERATIONAL,NALGONDA,17.07254515,79.26219636
M/s. GVV Filling Station,2,OPERATIONAL,SURYAPET,17.1362063,79.63325035
M/s. Sri Balaji Service Station,2,OPERATIONAL,YADADRI BHUVANAGIRI,17.66705132,79.08804682
M/s. Durga Bhawani Filling Station,2,OPERATIONAL,SURYAPET,17.1512294,79.6062123
M/s. Vamshi Filling Station,2,CNG_EQUIPMENT_WIP,YADADRI BHUVANAGIRI,17.2586854,78.8707185
M/s. Chandra Eshwara FS,2,CNG_EQUIPMENT_WIP,YADADRI BHUVANAGIRI,17.632837,79.027418
M/s. Venkata sai Filling Station,DBS,PROPOSED,NALGONDA,16.69569761,78.93419986
M/S. HP PUMP,DBS,PROPOSED,NALGONDA,17.28564026,79.09498063
M/s. Sri Balaji Filling Station,DBS,PROPOSED,NALGONDA,16.82962039,79.47910462
M/S. HPCL Pump,DBS,PROPOSED,NALGONDA,17.45582606,79.25697657
M/S. JAGDAMBA Filling Station,DBS,PROPOSED,NALGONDA,16.88672677,79.69673717
M/s. Padmavathi Filling Station,2,OPERATIONAL,YADADRI BHUVANAGIRI,17.34538302,78.82418021
M/S. IOCL Pump,DBS,PROPOSED,NALGONDA,17.56355821,78.7094852
M/s. Hanu Viswas FS,DBS,PROPOSED,NALGONDA,16.724185,79.641615
M/S. GBR Filling Station,DBS,PROPOSED,NALGONDA,16.86352174,79.10645506
M/S. Nalgonda Petroworld,DBS,PROPOSED,NALGONDA,17.0240194,79.33830264
M/s. Lavanya Filling Station,DBS,PROPOSED,NALGONDA,16.78660562,79.33141508
M/S. Tej Filling Station,Online,PROPOSED,NALGONDA,17.22891728,78.99562431
M/s Kanaka Durga Anjaneya Fs,DBS,PROPOSED,YADADRI BHUVANAGIRI,17.29418005,78.74492143
M/s. Vinodhini Filling Station,2,PROPOSED,SURYAPET,16.90691635,79.86272295
M/S. Kalyani Straw Board's,DBS,PROPOSED,SURYAPET,16.95510411,80.04500005
M/S. Chatrapathi Shivaji FS,DBS,PROPOSED,NALGONDA,16.72819955,79.21257619
M/s. Palle Saritha Filling Station,2,PROPOSED,SURYAPET,17.0226437,79.87242362
M/s. Manchala Auto Service,DBS,PROPOSED,YADADRI BHUVANAGIRI,17.5185942,78.8900676
M/S. HPCL Pump (2),DBS,PROPOSED,NALGONDA,17.17098538,79.8113304
M/S. Laxmi Filling Station,DBS,PROPOSED,NALGONDA,17.43122201,78.93615348
M/S. Laxmi Narsimha,2,PROPOSED,SURYAPET,16.78030118,79.85377702
Myhomes Construction Pvt Ltd,1,PROPOSED,SURYAPET,16.97597034,79.96892236
M/s. RP Filling Station,2,OPERATIONAL,NALGONDA,17.179648,79.258854
M/s. Srinivasa Agencies,2,OPERATIONAL,NALGONDA,16.861792,79.580229
Unnamed proposed site A,,PROPOSED,NALGONDA,16.4916384,79.12399004
Unnamed proposed site B,,PROPOSED,NALGONDA,16.48768798,79.1459627
M/S Adhoc Durga Power Fuels,2,CIVIL_WIP,SURYAPET,16.90692375,79.86269787
M/S. Kondal Reddy Fuel service,1,CNG_EQUIPMENT_WIP,NALGONDA,17.24544202,78.92332022
M/S. Laxmi Saraswathi filling station,1,PROPOSED,NALGONDA,17.21115878,79.16736521
jagadish petro mart,2,OPERATIONAL,YADADRI BHUVANAGIRI,17.57635121,78.94539595
Sai Ratna Filling station,DBS,PROPOSED,NALGONDA,17.04165402,79.26555602
M/S. Sri Sai Filling Station,DBS,PROPOSED,NALGONDA,17.462389,79.440333
M/s. Kamala Sai FS,DBS,PROPOSED,NALGONDA,17.162397,79.436725
Kethan Filling Station,DBS,PROPOSED,NALGONDA,17.393222,79.203472
Raghu Filling Station,DBS,PROPOSED,SURYAPET,17.151639,79.622833""",
"Warangal (TG) 9.70": """M/s. Bhargavi Filling Station,2,OPERATIONAL,MAHABUBABAD,17.60194866,80.00991826
M/s. Sri Ramana Filling Station,2,OPERATIONAL,WARANGAL (URBAN),17.97024368,79.49691245
M/s. TSSP Filling Station,2,OPERATIONAL,WARANGAL (URBAN),17.91956933,79.59643818
M/s. Sri Prataprudra Filling Station,2,OPERATIONAL,WARANGAL (URBAN),17.9998701,79.5555608
M/s. Ap Prison,2,OPERATIONAL,WARANGAL (URBAN),17.994349,79.5914386
Sunitha Filling Station,2,OPERATIONAL,JAYASHANKAR BHUPALPALLY,18.38009805,79.8393618
M/s. Sri Venkateswara FS,2,OPERATIONAL,JANGAON,17.84521201,79.36426857
M/s. Thirumala Service Station,2,OPERATIONAL,WARANGAL (URBAN),18.0459033,79.5337802
M/s. Kalyani Filling Station,2,OPERATIONAL,WARANGAL (RURAL),18.0490712,79.6615509
M/s. Srinivasa Filling Station,2,PROPOSED,JANGAON,17.7238536,79.1712849
Lakshmi Narsimha Fuels,Online,PROPOSED,WARANGAL (URBAN),17.96608671,79.62921756
Saritha Quality Fuels,Online,PROPOSED,WARANGAL (RURAL),17.96289287,79.63960284
Laxminarsimha Swamy Filling Station,DBS,PROPOSED,WARANGAL (RURAL),17.59840698,79.63931106
M/s. Orugallu Filling Station,DBS,PROPOSED,WARANGAL (URBAN),17.98543706,79.57395109
Sai Service Station,2,PROPOSED,HANAMKONDA,18.09482817,79.45018538
M/s Navya Fuel Services,1,PROPOSED,WARANGAL,17.97884363,79.60870235
Sri Venkateswara FS (Rural),1,PROPOSED,WARANGAL (RURAL),17.92433313,79.88536685
M/s. Nidigonda Filling Station,2,OPERATIONAL,JANGAON,17.7352316,79.2183317
Adithya Filling Station Hanamkonda,2,OPERATIONAL,WARANGAL,17.95154161,79.47728698
Shanmuka Filling Station,DBS,PROPOSED,JANGAON,17.75297222,79.24858333
SS ADHOC- JC Filling station,DBS,PROPOSED,JAYASHANKAR BHUPALPALLY,18.18856837,79.93065393""",
"Rangareddy-Medchal-Vikarabad (TG) 9.72": """M/S. Sai Durga Filling Station - IOCL,2,OPERATIONAL,RANGAREDDY,17.17644585,78.65393753
GV Filling station,2,OPERATIONAL,RANGAREDDY,16.97819526,78.50439403
M/s. Kanakam Service Station,2,OPERATIONAL,MEDCHAL-MALKAJGIRI,17.67982523,78.59520537
Sri raghavendra filling station,2,OPERATIONAL,RANGAREDDY,17.45365975,78.13856669
M/s. Saryu Service Station,2,OPERATIONAL,MEDCHAL-MALKAJGIRI,17.5274423,78.66918874
M/s Hadi Filling Station,2,OPERATIONAL,VIKARABAD,17.28098718,77.61185777
M/s. Sharfan and Sons Filling Station Pahadishareef,2,OPERATIONAL,RANGAREDDY,17.27834253,78.47377292
M/s. Bandi Lakshmi Kantham Filling Station,2,OPERATIONAL,MEDCHAL-MALKAJGIRI,17.4627019,78.72980121
M/s. SVR Enterprises,2,OPERATIONAL,RANGAREDDY,17.0888986,78.2389803
Sri Sai Balaji Filling Point HPCL,2,OPERATIONAL,RANGAREDDY,17.05515452,78.21103839
M/s. Perala Filling Station,2,OPERATIONAL,MEDCHAL-MALKAJGIRI,17.463747,78.743966
M/s. SVR Fuel Station,1,OPERATIONAL,RANGAREDDY,17.02099634,78.19764196
M/s. Kanaka Durga Filling Station,2,OPERATIONAL,RANGAREDDY,17.06494241,78.47306284
M/s. Sai Ram Filling Station,2,OPERATIONAL,VIKARABAD,17.16714516,77.87138135
Shamshabad airport filling station,2,OPERATIONAL,RANGAREDDY,17.24949802,78.47388609
Sai Filling Station IOCL Yacharam,2,OPERATIONAL,RANGAREDDY,17.05620165,78.66667934
M/s. Syed Imtiyazuddin G.Patel,2,OPERATIONAL,VIKARABAD,17.29694822,77.98643715
Totabai service station,2,OPERATIONAL,RANGAREDDY,17.33927092,78.31799444
COCO Thimmapur,1,OPERATIONAL,RANGAREDDY,17.15570366,78.29243584
M/s. BP Medchal,2,OPERATIONAL,MEDCHAL-MALKAJGIRI,17.66466985,78.48903824
M/s. Prabhu Leela Filling Station,1,OPERATIONAL,MEDCHAL-MALKAJGIRI,17.63158137,78.57036661
RGIA Airport FS,2,OPERATIONAL,RANGAREDDY,17.24181059,78.43048652
Farhan Filling Station,2,OPERATIONAL,MEDCHAL-MALKAJGIRI,17.54696072,78.61529938
M/s. RK Petromart,2,OPERATIONAL,RANGAREDDY,16.85687444,78.52949173
M/s. Arfath Filling Station,2,CIVIL_WIP,RANGAREDDY,17.1188089,78.26949874
M/s. Shree Bandeshwara Filling Station,2,CIVIL_WIP,VIKARABAD,17.05144784,77.53588586
M/s. Vimala Patil Filling Station Paddashapur,1,CIVIL_WIP,RANGAREDDY,17.21171858,78.33542297
M/s. Bahujan Fuels Dharur,2,OPERATIONAL,VIKARABAD,17.31282158,77.78606921
M/s. JS Fuels Filling Station,1,PROPOSED,RANGAREDDY,17.06712285,78.20509739
M/s. Charminar Service Station,2,OPERATIONAL,RANGAREDDY,17.2430307,78.36810362
M/s. Akshara Filling Station Chevella,0,CIVIL_WIP,RANGAREDDY,17.31606956,78.13438473
Tuba Filling Station BPCL,2,PROPOSED,RANGAREDDY,17.189423,78.30866
M/s. Sri Venkateshwara Filling Station,1,PROPOSED,RANGAREDDY,17.17339862,78.13519988
M/s. Manasapally Filling Station,1,PROPOSED,RANGAREDDY,17.13895297,78.37502438
M/s. Satya Krishna Filling Station,2,PROPOSED,VIKARABAD,17.28400168,77.56680316
M/s. GM Patel Filling Station,1,CNG_EQUIPMENT_WIP,RANGAREDDY,17.09716169,78.02939733
M/s. Vishnu Vardhan Reddy Filling Station,1,PROPOSED,MEDCHAL-MALKAJGIRI,17.63008954,78.51886259
M/s. Lalitha Parameswari Filling Station,1,PROPOSED,RANGAREDDY,17.45193182,78.12558306
Sulochana Filling Station Kacharam,2,PROPOSED,RANGAREDDY,17.253871,78.305547
M/s. Parnika Petro Mart,2,PROPOSED,MEDCHAL-MALKAJGIRI,17.63008312,78.44501013
GMR Airport Filling Station,2,PROPOSED,RANGAREDDY,17.244855,78.458557
M/s. VBS Fuel Points,2,PROPOSED,RANGAREDDY,17.38652094,78.23498399
M/s. Sri Manikanta Service Station,2,PROPOSED,RANGAREDDY,17.13256234,78.42737283
M/s. Sri Lakshmi Venkateshwara,2,PROPOSED,MEDCHAL-MALKAJGIRI,17.64292929,78.48555895
M/s. Sri Venkateshwara Filling Station (2),1,PROPOSED,RANGAREDDY,17.16172354,78.31102861
M/s. Tulja Bhavani Filling Station,2,PROPOSED,RANGAREDDY,17.39777287,78.30100382
M/s. Sri Laxmi Balaji Petro Fills,2,PROPOSED,RANGAREDDY,17.20841519,78.51327592
M/s. TS Police site,2,PROPOSED,RANGAREDDY,17.33176106,78.28889928
VSY Filling Station Nadargul,2,OPERATIONAL,RANGAREDDY,17.266402,78.539268
M/s. Jay Hanuman Filling Point,2,PROPOSED,RANGAREDDY,17.21513552,78.47720669
Patel Filling station,2,PROPOSED,RANGAREDDY,17.239279,78.761466
M/s. Vekata Sai Filling Station,1,PROPOSED,RANGAREDDY,17.38196471,78.1489734
M/s. Faiyaz & CO,2,PROPOSED,VIKARABAD,17.2716437,77.57623189
M/s. Swastic Filling Station,1,OPERATIONAL,RANGAREDDY,17.24062644,78.14073881
Unnamed proposed site,,PROPOSED,VIKARABAD,17.2560295,77.80230117
M/s. Vaibhav Filling Station,1,OPERATIONAL,RANGAREDDY,17.30606415,78.14493649
M/s. Shree Ram Swamy Energy Station,2,PROPOSED,VIKARABAD,17.32824997,77.91831702
Sree Kashi Viswanath Filling Station,1,PROPOSED,MEDCHAL-MALKAJGIRI,17.66849447,78.59794057
Sri Lakshmi Filling Station HPCL Rajabollaram,2,PROPOSED,MEDCHAL-MALKAJGIRI,17.63328635,78.53191852
New DODO station,Online,PROPOSED,RANGAREDDY,17.12841,78.27838
M/s. Likhitha SS,Online,PROPOSED,RANGAREDDY,17.186301,78.4718479
New Retail Outlet A,DBS,PROPOSED,RANGAREDDY,17.18788,78.3284
New Retail Outlet B,DBS,PROPOSED,RANGAREDDY,17.23833,78.39697
M/s. Priyadarshini Filling station,DBS,PROPOSED,VIKARABAD,17.09637,77.6358
New Retail Outlet C,DBS,PROPOSED,RANGAREDDY,17.22596,78.19433""",
"Mahabubnagar-Gadwal (TG) 11.55": """sri ala sai fuel station,2,OPERATIONAL,MAHABUBNAGAR,16.65315833,78.00698667
Highway 79 Gas Station BPCL,2,OPERATIONAL,MAHABUBNAGAR,16.78908622,78.13887939
Hazi gaffer filling station,2,OPERATIONAL,MAHABUBNAGAR,16.74736014,77.99260811
Saradhi filling station,2,OPERATIONAL,JOGULAMBA GADWAL,15.9852429,77.97500977
Ayyappa filling station,2,OPERATIONAL,NAGARKURNOOL,16.67434778,78.49841473
Tirumalagutta service station,2,OPERATIONAL,MAHABUBNAGAR,16.75750409,77.97569578
TS Agro,2,OPERATIONAL,WANAPARTHY,16.36454424,78.05038403
Sri Rama Filling Station,2,OPERATIONAL,NARAYANPET,16.60255634,77.73349335
Raghuvamsi filling station,2,OPERATIONAL,JOGULAMBA GADWAL,15.88436205,78.0162894
DKR Alivelamma Filling station,2,OPERATIONAL,MAHABUBNAGAR,16.58652646,77.96719138
Uttara Enterprises,2,CIVIL_WIP,MAHABUBNAGAR,16.9103555,78.17804016
SS Enterprise,2,OPERATIONAL,WANAPARTHY,16.16691765,77.95030192
NLK filling station,2,OPERATIONAL,WANAPARTHY,16.33660995,77.94858238
SLN Filling Station,DBS,PROPOSED,NAGARKURNOOL,16.46377716,78.34574602
Srinivasa Filling Station,DBS,PROPOSED,MAHABUBNAGAR,16.86687444,78.1629498
Maruthi filling station,2,PROPOSED,NAGARKURNOOL,16.56670759,78.68576663
BP Rangareddy guda petrol pump,2,PROPOSED,MAHABUBNAGAR,16.89708622,78.17392848
Amadabakula Filling Station,DBS,PROPOSED,WANAPARTHY,16.33403079,77.94970029
TSSP 10th battalion filling station,DBS,PROPOSED,JOGULAMBA GADWAL,16.15223585,77.91560502
PVR Fuel Station,2,PROPOSED,MAHABUBNAGAR,16.74951822,78.1494752
sri sainath fuel Park,2,PROPOSED,MAHABUBNAGAR,16.72540281,78.40970159
HiTech Fuel Point,2,PROPOSED,MAHABUBNAGAR,16.75292728,78.02645253
UNI Traders,DBS,PROPOSED,JOGULAMBA GADWAL,16.08636172,77.8980023
Purnima Filling Station,2,PROPOSED,MAHABUBNAGAR,16.76654912,78.17083744
Jadcherla filling station,2,PROPOSED,MAHABUBNAGAR,16.76526746,78.12353413
Sri sai filling station,2,PROPOSED,NAGARKURNOOL,16.66522456,78.5040053
Seven hills Highway FS,2,PROPOSED,MAHABUBNAGAR,16.79315454,78.14071889
Kailas Auto Supplies,2,PROPOSED,MAHABUBNAGAR,16.75334589,78.02397051
Sri Balaji Petrolium,2,PROPOSED,MAHABUBNAGAR,16.72089996,78.0714203
Aakarapu Balakrishnamma FS,DBS,PROPOSED,NAGARKURNOOL,16.49592332,78.29552877
Sai baba filling station,2,PROPOSED,MAHABUBNAGAR,16.77081691,78.13858338
Premalatha filling Station,2,PROPOSED,NARAYANPET,16.74109021,77.49986096
Hasim Filling Station,2,PROPOSED,MAHABUBNAGAR,16.7631442,77.99306062
Sree Laxmi Filing Station,2,PROPOSED,MAHABUBNAGAR,16.73748564,77.98860948
Satyabala Pure Fuels,2,PROPOSED,WANAPARTHY,16.2996001,77.95298176
Venkata manjunatha FS,2,PROPOSED,NAGARKURNOOL,16.53192652,78.68083358
JK fuel Terminus,2,PROPOSED,MAHABUBNAGAR,16.95604767,78.18508968
Kanakadurga Filling station,DBS,PROPOSED,JOGULAMBA GADWAL,15.94910892,78.0151593
SankarLingam Filling Station,DBS,PROPOSED,NAGARKURNOOL,16.40155421,78.64737172
Balaji filling Station,DBS,PROPOSED,NARAYANPET,16.869974,77.38506
Military filling station,DBS,PROPOSED,NAGARKURNOOL,16.402122,78.659806
Laxmi venkateswara filling Station (IOCL),DBS,PROPOSED,MAHABUBNAGAR,16.76567,78.159243
SNS Filling Station (IOCL),DBS,PROPOSED,WANAPARTHY,16.179284,77.975786
Adoc Sudha Fuel Station,DBS,PROPOSED,NARAYANPET,16.742586,77.490115
COCO Bijinepalli (IOCL),DBS,PROPOSED,NAGARKURNOOL,16.539879,78.197898
Sudha F/s Mahabubnagar,DBS,PROPOSED,MAHABUBNAGAR,16.732914,77.996306""",
}
# Yadgir (Karnataka) rows of GA 11.55 deliberately left out: outside AP-TG.

MEGHA_MS = [  # Mother stations (layer 1)
("Mother station Nunna","Krishna (AP) 5.06","OPERATIONAL",16.557418,80.674617),
("Mother station Yanamalakuduru","Krishna (AP) 5.06","OPERATIONAL",16.476877,80.680159),
("Mother station Vedurupavuluru","Krishna (AP) 5.06","OPERATIONAL",16.575079,80.736183),
("APGENCO MCGDPL COCO","Krishna (AP) 5.06","PROPOSED",16.593646,80.521480),
("Mother station Kommala","Warangal (TG) 9.70","OPERATIONAL",17.951610,79.751731),
("Mother station Warangal","Warangal (TG) 9.70","PROPOSED",17.979253,79.609734),
("Mother station Kothur","Rangareddy-Medchal-Vikarabad (TG) 9.72","OPERATIONAL",17.141726,78.273247),
("Mother station Potharam","Rangareddy-Medchal-Vikarabad (TG) 9.72","OPERATIONAL",17.661828,78.670493),
("Mother station Maheswaram","Rangareddy-Medchal-Vikarabad (TG) 9.72","OPERATIONAL",17.128634,78.417129),
("Mother station Rajapur","Mahabubnagar-Gadwal (TG) 11.55","OPERATIONAL",16.839013,78.156176),
("Mother station Chityala","Nalgonda-Suryapet-Yadadri (TG) 9.73","OPERATIONAL",17.231416,79.090800),
("Mother station Miryalaguda","Nalgonda-Suryapet-Yadadri (TG) 9.73","READY_FOR_COMMISSIONING",16.873690,79.567023),
("Mother station Kodad (Khammam GA)","Khammam-Bhadradri (TG) 9.68","OPERATIONAL",17.215969,80.117404),
]
MEGHA_CGS = [  # City gate stations (layer 3) and CGS-cum-mother stations (layer 4)
("CGS cum Mother Station, Agiripalli (Chopparametla)","Krishna (AP) 5.06",16.678390,80.805567,"Krishna GA intake; source line not published"),
("CGS, Nangegadda","Krishna (AP) 5.06",15.961905,80.940812,"Coastal Krishna intake; source not published"),
("CGS cum Mother Station, Thammarabandapalem (Kodad)","Khammam-Bhadradri (TG) 9.68",17.017902,79.993592,"Fed from PIL MLV-8 tap-off on NH-365A"),
("CGS cum Mother Station, Valigonda (Sunkishala)","Nalgonda-Suryapet-Yadadri (TG) 9.73",17.401282,79.021461,"PIL exit 'MEIL Voligonda'"),
("CGS, Gunjuloor","Nalgonda-Suryapet-Yadadri (TG) 9.73",17.098357,79.751854,"Coordinates from GIS geometry (attribute blank)"),
("CGS, Narsampet","Warangal (TG) 9.70",17.933739,79.909196,"GA designated on GITL Kunchanapalli-Ramagundam line"),
("CGS, Ghanpur","Rangareddy-Medchal-Vikarabad (TG) 9.72",17.637409,78.528220,"Near PIL Shamirpet section"),
("CGS cum Mother Station, Burugupalli","Rangareddy-Medchal-Vikarabad (TG) 9.72",17.553083,77.908540,"Near PIL Sadashivpet exit (MEIL)"),
]

# ---------------- Bhagyanagar Gas (engage.bglgas.com station locators) ----------------
BGL_HYD = """Shamirpet (BGL-1 Mother station),17.5970528,78.5438472
Medchal (BGL-2),17.6337861,78.4869417
Hakimpet (BGL-3 TSRTC depot),17.5460056,78.5361806
Cantonment (BGL-4 TSRTC depot),17.4477111,78.4982139
Saroornagar (BGL-5),17.3556722,78.5451389
Lalitha Devi Petrol Pump RP Road,17.4328333,78.4929
Sapthagiri FS Meerpet,17.3177056,78.5184833
Chakra FS Nampally,17.388752,78.474377
KVS SS Bowenpally,17.47365,78.4738028
Auto Prime Chadarghat,17.38195,78.492771
Kukatpally SS,17.4876833,78.4111389
Attapur Auto Services,17.361758,78.446625
HPCL Miyapur,17.4915,78.3537
Hy-tech Fuel Station Kishanbagh,17.3590278,78.4427222
Rajashree SS Bahadurpura,17.3486028,78.4520389
Pendhota Brothers FS Katedan,17.307982,78.431586
Sri Balaji Kailash FS Hasthinapuram,17.3298278,78.5528417
Sri Mallikarjuna SS RC Puram-1,17.4957833,78.3165028
Sidharth FS Bahadurpally,17.5690278,78.4246111
Sri Sai Narsimha Fuels Chandrayangutta,17.325642,78.477347
Sri Venkateswara FS Balanagar,17.4699917,78.4370556
GMR FS Mailardevpally,17.3148056,78.4591389
Hi Tech FS Hafeezpet-1 (Mother station),17.4859722,78.3579444
Sri SSV Petroleum Peerzadiguda,17.4041083,78.5844
Sainath SS Vanasthalipuram,17.3390833,78.5677222
Hayat FS Hayathnagar,17.3223972,78.6114139
Sai Ram FS Chintal,17.5059722,78.4667778
Star Quality Fuel Pet-Basheerbagh,17.5151972,78.4796944
Sainath FS Attapur,17.3574389,78.4245972
Shaktinagar FS,17.3361111,78.5516667
Jayleela FS Uppal,17.4021111,78.57375
Janata SS Hassan Nagar,17.3345222,78.4422194
Bhargavi FS Nagaram-1,17.4868889,78.6
Nacharam FS,17.4413333,78.5651944
Sai Nikhil SS Champapet-1,17.3491667,78.5133611
Ramanthapur FS,17.3978889,78.5335833
Sri Siddhi Vinayaka FS Parvathapuram,17.3964389,78.5897139
Highway 9 Chaithanyapuri,17.3686917,78.5334944
PBH Petro Hub Narapally,17.419,78.6350056
Madannapet FS,17.3517778,78.5066389
Ramaram FS Gajularamaram,17.5234556,78.4247472
Rayyan Fuels Moinbagh,17.3442778,78.4940556
JMR FS Mansoorabad,17.3540722,78.5556083
Kailash FS Alkapuri-Nagole,17.3674806,78.5575056
Sri Venkateswara FS Nagaram-2,17.4866167,78.600325
Shri Bhavani Ganesh SS Patancheru-1,17.5130111,78.2910194
Sri Laxmi FS Bachupally-1,17.5400944,78.36775
Srikanth FS Yapral,17.5084111,78.5413444
My Nation FS Cherlapally,17.4728806,78.5892417
MG SS Ghatkesar,17.4434167,78.6831944
Sai Priya FS RTC X Road,17.4093056,78.4979444
TS Civil Supplies Hafeezpet-2,17.4893056,78.3539167
Onus Petro Services Alwin X Road,17.4939722,78.35275
Yogitha FS Bachupally-2,17.5389444,78.35925
Metro Filling Point Shaheen Nagar,17.2978333,78.4769722
SV Goud Fuel Point Balapur X Road,17.3311944,78.5203611
Tas FS Jillelaguda,17.3266944,78.5259722
Balaji FS IDA Bollaram,17.5495556,78.3496667
Nikhil Fuel Point Dhoolapally,17.5446833,78.4736528
Medchal FS Medchal-2,17.604975,78.4899611
Avinash Enterprises Serilingampalli,17.4793611,78.3186444
Krishna FS Thummukunta,17.5707833,78.5578444
Sri Vijaya SS Satamrai,17.2818722,78.4112417
Mahmood FS Yousufguda,17.4363333,78.4291556
Isnapur FS,17.5432889,78.2226278
Auto Supplies Champapet-2,17.3428833,78.5143333
MSA Auto Services Nanakramguda,17.4271389,78.3350278
Krishna SS RC Puram-2,17.4969056,78.315225
Malakpet SS Pedda Amberpet,17.319875,78.6513
Cyber FS Madinaguda,17.4950333,78.3366361
Aaradya FS Batasingaram,17.3033333,78.7344778
BP Rudraram,17.5603722,78.1783028
HP Auto Care Osmania Tarnaka,17.41975,78.5238056
Vara Siddi Vinayaka FS Patancheru-2,17.5284,78.2679528
COCO Hitech City IOC Madhapur,17.444037,78.376898
Thumu Venkateshwara FS Moosapet,17.4711667,78.4270278
Maruti Fill Well Uppal-2,17.40175,78.5765"""
# 5 Hyderabad stations have no map pin on BGL's page: Neha FS Keesara, Sri Laxmi FS Raja Bollaram,
# Vaishnodevi FS Bachupally-3, Gandimaisamma FS Bahadurpally-2, RK Fuel Mart Kharmanghat.
BGL_KKD = """CGS cum Mother Station Vakalapudi,17.008209,82.27544
JP Fuel Station Kakinada,16.953432,82.23648
Sri Vivekananda Agencies Sarpavaram,16.9943268,82.2428836
Tirumala Agencies Peddapuram,17.07571,82.121769
Swamy Auto Care Nadakuduru,16.917078,82.207636
Varalakshmi Petroleum Gollaprolu,17.148577,82.28112
Ujwala FS Achampeta,17.024038,82.236036
Lakshmi Ganapathi Agencies Pithapuram,17.132376,82.254818
Sri Lakshmi Srinivasa Agencies Vetlapalem,17.026299,82.142311
Raja FS Turangi,16.932684,82.2283272
TSN Reddy Agencies Uppalanka,16.912439,82.238613
Ambica Fuels Samalkot,17.0595493,82.1640874
Naga Jyothi FS Samalkot,17.030438,82.200853"""
# Vijayawada: BGL lists 28 stations with addresses but only short map links -> locality-level placement (approx.)
BGL_VJA = """Mother station Vidyadharapuram,16.528,80.596
Ravindra Oil Co Bhavanipuram,16.533,80.598
Basaweswara FS Ajit Singh Nagar,16.536,80.640
Radha Krishna SS Tadepalli,16.480,80.601
APSRTC Depot Vidyadharapuram,16.527,80.593
APSRTC Depot Governorpet-2,16.513,80.627
APSRTC Depot Ibrahimpatnam,16.590,80.522
GSR Vanadurga FS Gollapudi,16.540,80.585
Prakash Fuel Point Autonagar,16.502,80.668
SCR Diesel Loco Shed,16.520,80.632
Nava Bhargava FS Ibrahimpatnam NH-9,16.585,80.531
Andhra Engineering Co Bhavanipuram,16.534,80.601
Ravi SS Ibrahimpatnam,16.592,80.526
Sai Krishna FS Nunna-Payakapuram,16.551,80.655
Sri Srinivasa FS Prasadampadu,16.531,80.701
Vijayalakshmi Oil Nidamanuru,16.511,80.725
JNR & Son FS Bhavanipuram,16.536,80.594
Radha Krishna SS Kundavari Kandrika,16.541,80.642
Jay Ramanjaneya SS Kanuru,16.490,80.690
Siri Sri Fuels Ambapuram,16.556,80.620
SVK Fuel Ambapuram,16.557,80.623
K Rama Mohan Rao Works Autonagar,16.501,80.664
District Jail HPCL RO Gandhinagar,16.515,80.625
Ravi Kiran FS Enikepadu,16.520,80.735
Bharathi Raghava Fuels Ambapuram,16.558,80.617
Siva Parvati FS Prasadampadu,16.529,80.703
Chennupati Vinay RO Autonagar,16.504,80.670
Ramalingeswara Fuels Yanamalakuduru,16.481,80.671"""

# ---------------- Trunk-pipeline nodes (from the report; approx unless noted) ----------------
PIPE_NODES = [
("GITL line end: RFCL Ramagundam","GITL / IOCL",18.76,79.47,"approx"),
("AGP LCNG hub Putlampalli, Kadapa","AGP (LNG by truck)",14.43626,78.86255,"village"),
("Godavari Gas CNG mother station Dowleswaram","Godavari Gas",16.95,81.78,"approx"),
]
# Schematic trunk routes (straight segments between known nodes, NOT surveyed alignments)
ROUTES = []  # built from GOBARdhan IP/SV points below

CBG = []  # replaced by GOBARdhan registry below
SITES = [
("Madhira (reference centre)",16.92346,80.36293,"Nominatim village centroid"),
("Site A: Dendukuru family land (Harivi BioEnergy, GOBARdhan P-HAPL-TS-0001), Madhira mandal, TG",16.912078,80.40102,"GOBARdhan registration"),
("Site B: Penuganchiprolu land (~1.5 km from PIL MLV-7), NTR dist, AP",16.90342,80.24672,"village centroid"),
("Site C: Sri Harini Textiles land, Tirumalagiri (Jaggayyapeta mdl), AP",16.90870,80.13726,"village centroid; Tirumalagiri, Jaggayyapeta assumed"),
]
TORRENT = [
("Sri Sai Filling Station (HPCL), Sangareddy-Narsapur Rd","Medak",17.68,78.30,"approx (pin 502313)"),
("Goel Fuel Station (BPCL), NH-44 Masaipet","Medak",17.90685,78.46340,"village"),
("Medak Filling Station (HPCL), Avusulapally","Medak",18.04,78.26,"approx (Medak town)"),
("Sri Sai Ram FS (HPCL), Gummadidala","Medak",17.68229,78.36722,"village"),
("Tejas Filling Station (HPCL), Manoharabad","Medak",17.76661,78.46674,"village"),
("COCO Bandamailaram (Torrent)","Siddipet",17.69445,78.50662,"village"),
("Balaji Filling Station (BPCL), Lingareddipalli","Siddipet",18.03,78.85,"approx"),
("Jayraj FS (IOCL), Kuknoorpally","Siddipet",17.89117,78.79570,"village"),
("KJV Fuels (HPCL), Pregnapur, Gajwel","Siddipet",17.86,78.68,"approx"),
("Laxmi & Narayana (HPCL), Lakshmakkapalli","Siddipet",17.72,78.63,"approx"),
("Savitha Filling Station (BPCL), Siddipet","Siddipet",18.00559,78.89611,"town"),
("Torrent Gas Station, Indresham","Sangareddy",17.56661,78.26302,"village"),
("BP Peddapur (BPCL), NH-65","Sangareddy",17.61331,78.02812,"village"),
("BP Zaheerabad (BPCL)","Sangareddy",17.67940,77.61531,"town"),
("Expressway FS (IOCL), Malkapur NH-65","Sangareddy",17.58123,78.05638,"village"),
("Harika (HPCL), Nandikandi, Sadashivpet bypass","Sangareddy",17.61247,77.99182,"village"),
("Mahalakshmi FS (HPCL), Narayankhed","Sangareddy",18.03479,77.77730,"town"),
("Sai Krishna Shashank FS (BPCL), Jogipet","Sangareddy",17.84,78.06,"approx (town)"),
("Sri Balaji FS (BPCL), Kollur","Sangareddy",17.44447,78.25160,"village"),
("Sri Durga Bhavani FS (HPCL), Fasalwadi","Sangareddy",17.64038,78.12312,"village"),
]
MNGL = [
("Sri Kanakadurga Service Station, Tekriyal","Kamareddy",18.349587,78.307160),
("Rani Jhalakri Filling Station, Devunipally","Kamareddy",18.324145,78.311730),
("Harish Enterprises, Nadipally","Nizamabad",18.624716,78.187091),
("Goamukhi Filling Station, Madhavnagar","Nizamabad",18.655717,78.126857),
("Shri Vijaya Durga FS, Kammajiwadi","Kamareddy",18.449328,78.230298),
("Sarang Autolines, Dichpally","Nizamabad",18.587775,78.223775),
("Pervez Filling Station, Perkit","Nizamabad",18.803772,78.314398),
("Girijan Filling Station, Sofinagar","Nirmal",19.067876,78.350145),
("Sri Padmavathi Balaji FS (BPCL), Srirampur","Mancherial",18.857185,79.489939),
("Sri Srinivasa Filling Station, Jannaram","Mancherial",19.116477,79.004217),
("Guru Raj Prasad Automobiles (BPCL), Keslapur","Asifabad",19.356303,79.308431),
]
AGP_TOWNS = [
("Tirupati",13.63164,79.42317),("Tirumala",13.68682,79.35241),("Srikalahasti",13.75180,79.70023),
("Chittoor",13.21612,79.09728),("V. Kota",13.00198,78.48686),("Kuppam",12.74523,78.34433),
("Madanapalle",13.55582,78.50149),("Palamaner",13.14904,78.72928),("Kadapa LCNG, Putlampalli IDA",14.43626,78.86255),
("Puttaparthi (CNG-cum-DCU)",14.16368,77.81250),("Proddatur",14.75560,78.55015),("Vinjamur",14.83684,79.58061),
("Tada (DBS)",13.58857,80.03614),("Menakuru (Naidupeta)",13.91694,79.84151),
]

def rows(block):
    return list(csv.reader(io.StringIO(block)))

feats=[]
def add(kind, name, operator, ga, status, lat, lon, prec, note=""):
    feats.append(dict(k=kind,n=name,o=operator,g=ga,s=status,lat=round(lat,6),lon=round(lon,6),p=prec,t=note))

TYPE={"1":"Type code 1 (likely online, on steel line)","2":"Type code 2 (likely daughter/booster)","0":"Type 0","DBS":"Daughter booster","Online":"Online (on steel line)","":""}
for ga,block in MEGHA_CNG.items():
    for r in rows(block):
        name,typ,st,dist,la,lo=r
        la,lo=float(la),float(lo)
        if la>40: la,lo=lo,la
        kind="cng_op" if st=="OPERATIONAL" else "cng_wip"
        add(kind,name.strip(),"Megha City Gas",ga,st.replace("_"," ").title(),la,lo,"operator GIS",f"{dist.title()}; {TYPE.get(typ,typ)}")
for n,ga,st,la,lo in MEGHA_MS:
    add("mother",n,"Megha City Gas",ga,st.replace("_"," ").title(),la,lo,"operator GIS")
for n,ga,la,lo,note in MEGHA_CGS:
    add("cgs",n,"Megha City Gas",ga,"Operational",la,lo,"operator GIS",note)
for r in rows(BGL_HYD):
    n,la,lo=r; kind="mother" if "Mother" in n else "cng_op"
    add(kind,n,"Bhagyanagar Gas","Hyderabad (TG) 99.09","Operational",float(la),float(lo),"operator map pin")
for r in rows(BGL_KKD):
    n,la,lo=r; kind="cgs" if "CGS" in n else "cng_op"
    add(kind,n,"Bhagyanagar Gas","Kakinada (AP) 1.04","Operational",float(la),float(lo),"operator map pin")
for r in rows(BGL_VJA):
    n,la,lo=r; kind="mother" if "Mother" in n else "cng_op"
    add(kind,n,"Bhagyanagar Gas","Vijayawada (AP) 99.06","Operational",float(la),float(lo),"approx (locality)","Address on BGL locator; pin placed by locality")
for n,o,la,lo,p in PIPE_NODES:
    add("pipe",n,o,"","Operating",la,lo,p)
for n,where,st,la,lo,p in CBG:
    add("cbg",n,"CBG developer",where,st,la,lo,p)
for n,la,lo,p in SITES:
    add("site",n,"Harivi Agro","","Reference" if "Madhira" in n and "Site" not in n else "Candidate",la,lo,p)
for n,d,la,lo,p in TORRENT:
    add("cng_op",n,"Torrent Gas","Medak-Siddipet-Sangareddy (TG) 9.71","Operational",la,lo,p,f"{d}; address from Torrent locator, placed by village")
for n,d,la,lo in MNGL:
    add("cng_op",n,"MNGL","Nizamabad-Adilabad (TG) 11.54","Operational",la,lo,"operator map pin",d)
for n,la,lo in AGP_TOWNS:
    add("cng_op","AGP station(s): "+n,"AGP City Gas","Rayalaseema / Nellore (AP)","Operational (reported)",la,lo,"town-level","Town named in AGP press releases; exact station not public")


GB="/nonexistent/"  # falls back to ../data/gobardhan
import os
if not os.path.exists(GB): GB=os.path.join(os.path.dirname(os.path.abspath(__file__)),"..","data","gobardhan")+"/"
CL=list(csv.DictReader(open(GB+"gobardhan_clusters_aptg.csv",encoding="utf-8-sig")))
for c in CL:
    tap=c["tapOffAvailable"].lower()=="true"
    add("ipsv" if tap else "ipsv_no",c["name"],c["gridPipelineOperator"] or c["pipelineNetwork"],c["state"],"Tap-off available" if tap else "No tap-off",float(c["lat"]),float(c["lng"]),"GOBARdhan/GAIL",
        f"{c['pipelineNetwork']} · {c['pipelineName'][:70]} · code {c['code']} · {c['plants_within_75km']} registered plants ({c['tpd_within_75km']} TPD) within 75 km")
pil=sorted([c for c in CL if c["pipelineNetwork"]=="PIL" and "Tap Off Point 14" not in c["name"]],key=lambda c:-float(c["lng"]))
ROUTES.append(("PIL East-West (through GAIL-listed MLVs; straight segments)",[(float(c["lat"]),float(c["lng"])) for c in pil if float(c["lng"])>77.5]))
gitl=sorted([c for c in CL if c["pipelineNetwork"]=="GITL"],key=lambda c:float(c["lat"]))
ROUTES.append(("GITL Kunchanapalli-Ramagundam (through listed SVs; straight segments)",[(float(c["lat"]),float(c["lng"])) for c in gitl]))
PL=list(csv.DictReader(open(GB+"gobardhan_plants_aptg.csv",encoding="utf-8-sig")))
for p in PL:
    if not p["lat"]: continue
    add("cbg",p["name"].split("-",2)[-1] if p["name"].startswith("P-") else p["name"],"Registered CBG plant",p["gaName"],p["status"].replace("_"," ").title(),float(p["lat"]),float(p["lon"] if "lon" in p else p["lng"]),"GOBARdhan registry",
        f"{p['capacityTpd']} TPD · {p['feedstockCategory']} · {p['district']}, {p['state']} · GA {p['gaId']} · nearest tap-off {p['nearest_tapoff_ipsv']} ({p['nearest_tapoff_km']} km) · {p['plantId']}")
GA=list(csv.DictReader(open(GB+"gobardhan_ga_capacity_aptg.csv",encoding="utf-8-sig")))
GAOUT={g["gaId"]:{"name":g["gaName"],"cgd":g["cgdEntityName"],"intake":g["intakeCapacityTpd"],"committed":g["committedOfftakeTpd"],"residual":g["residualCapacityTpd"]} for g in GA}

def hav(a,b,c,d):
    R=6371; p1,p2=math.radians(a),math.radians(c); dp=p2-p1; dl=math.radians(d-b)
    x=math.sin(dp/2)**2+math.cos(p1)*math.cos(p2)*math.sin(dl/2)**2
    return 2*R*math.asin(math.sqrt(x))

json.dump({"features":feats,"routes":ROUTES,"ga":GAOUT},open("data.json","w"),separators=(",",":"))
from collections import Counter
print(Counter(f["k"] for f in feats), len(feats))
print(Counter((f["o"],f["k"]) for f in feats if f["k"] in("cng_op","cng_wip","mother","cgs")))
# proximity summary for candidate sites
for n,la,lo,_ in SITES:
    print("\n==",n)
    near=sorted(((hav(la,lo,f["lat"],f["lon"]),f) for f in feats if f["k"] in("cgs","mother","cng_op","cng_wip","ipsv")),key=lambda x:x[0])
    for d,f in near[:8]:
        print(f"  {d:5.1f} km  [{f['k']}] {f['n']} ({f['o']}, {f['s']})")
    for R in (25,50):
        c=sum(1 for d,f in near if d<=R and f["k"]=="cng_op"); w=sum(1 for d,f in near if d<=R and f["k"]=="cng_wip")
        print(f"  within {R} km: {c} operational CNG, {w} WIP/proposed")
