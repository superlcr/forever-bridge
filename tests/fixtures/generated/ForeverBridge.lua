
ForeverBridgeDB = {
	["addon"] = "1.0.0",
	["chars"] = {
		["Player-4701-0A1B2C3D"] = {
			["hist"] = {
				["auction"] = {
					["head"] = 4,
					["n"] = 1000,
					["rows"] = {
						{
							["count"] = 10,
							["ev"] = "post",
							["id"] = 2589,
							["price"] = 500,
							["seq"] = 29,
							["t"] = 1798357404,
						}, -- [1]
						{
							["ev"] = "sold",
							["id"] = 2589,
							["name"] = "亚麻布",
							["seq"] = 30,
							["t"] = 1798357407,
						}, -- [2]
						{
							["count"] = 20,
							["ev"] = "buy",
							["id"] = 14047,
							["seq"] = 31,
							["t"] = 1798357407,
						}, -- [3]
					},
				},
				["craft"] = {
					["head"] = 2,
					["n"] = 1000,
					["rows"] = {
						{
							["count"] = 1,
							["item"] = 2581,
							["n"] = "厚亚麻绷带",
							["prof"] = "急救",
							["seq"] = 34,
							["spell"] = 3276,
							["t"] = 1798357409,
						}, -- [1]
					},
				},
				["death"] = {
					["head"] = 2,
					["n"] = 200,
					["rows"] = {
						{
							["instance"] = "死亡矿井",
							["killer"] = {
								["name"] = "艾德温·范克里夫",
								["npc"] = 639,
							},
							["seq"] = 47,
							["t"] = 1798357505,
							["zone"] = "死亡矿井",
						}, -- [1]
					},
				},
				["encounter"] = {
					["head"] = 3,
					["n"] = 500,
					["rows"] = {
						{
							["diff"] = 1,
							["ev"] = "start",
							["id"] = 1144,
							["name"] = "艾德温·范克里夫",
							["seq"] = 45,
							["size"] = 5,
							["t"] = 1798357500,
						}, -- [1]
						{
							["diff"] = 1,
							["dur"] = 5,
							["ev"] = "end",
							["id"] = 1144,
							["meter"] = {
								["dispels"] = 1,
								["dmg"] = 152000,
								["dps"] = 1600,
								["heal"] = 21000,
								["interrupts"] = 2,
								["taken"] = 34000,
							},
							["name"] = "艾德温·范克里夫",
							["ok"] = true,
							["seq"] = 46,
							["size"] = 5,
							["t"] = 1798357505,
						}, -- [2]
					},
				},
				["instance"] = {
					["head"] = 3,
					["n"] = 500,
					["rows"] = {
						{
							["diff"] = 1,
							["diffName"] = "普通",
							["ev"] = "enter",
							["instanceID"] = 36,
							["maxPlayers"] = 5,
							["name"] = "死亡矿井",
							["seq"] = 44,
							["t"] = 1798357500,
							["type"] = "party",
						}, -- [1]
						{
							["diff"] = 1,
							["diffName"] = "普通",
							["ev"] = "leave",
							["instanceID"] = 36,
							["maxPlayers"] = 5,
							["name"] = "死亡矿井",
							["seq"] = 49,
							["t"] = 1798357516,
							["type"] = "party",
						}, -- [2]
					},
				},
				["level"] = {
					["head"] = 2,
					["n"] = 60,
					["rows"] = {
						{
							["level"] = 60,
							["seq"] = 50,
							["t"] = 1798357516,
						}, -- [1]
					},
				},
				["loot"] = {
					["head"] = 8,
					["n"] = 2000,
					["rows"] = {
						{
							["count"] = 1,
							["id"] = 4306,
							["seq"] = 3,
							["t"] = 1798357335,
							["via"] = "self",
						}, -- [1]
						{
							["count"] = 3,
							["id"] = 2770,
							["n"] = "铜矿石",
							["q"] = 1,
							["seq"] = 8,
							["src"] = {
								["npc"] = 1234,
							},
							["t"] = 1798357354,
							["via"] = "self",
							["zone"] = "西部荒野",
						}, -- [2]
						{
							["count"] = 1,
							["id"] = 99001,
							["n"] = "未缓存的戒指",
							["seq"] = 11,
							["t"] = 1798357355,
							["via"] = "roll",
							["zone"] = "西部荒野",
						}, -- [3]
						{
							["count"] = 1,
							["id"] = 99001,
							["n"] = "未缓存的戒指",
							["seq"] = 12,
							["src"] = {
								["npc"] = 1234,
							},
							["t"] = 1798357356,
							["via"] = "self",
							["zone"] = "西部荒野",
						}, -- [4]
						{
							["count"] = 1,
							["id"] = 159,
							["n"] = "清凉的泉水",
							["q"] = 1,
							["seq"] = 25,
							["t"] = 1798357395,
							["via"] = "vendor",
							["zone"] = "西部荒野",
						}, -- [5]
						{
							["count"] = 20,
							["id"] = 2840,
							["n"] = "铜锭",
							["q"] = 1,
							["seq"] = 28,
							["t"] = 1798357402,
							["via"] = "mail",
							["zone"] = "西部荒野",
						}, -- [6]
						{
							["count"] = 1,
							["id"] = 2581,
							["n"] = "厚亚麻绷带",
							["q"] = 1,
							["seq"] = 33,
							["t"] = 1798357409,
							["via"] = "created",
							["zone"] = "西部荒野",
						}, -- [7]
					},
				},
				["money"] = {
					["head"] = 12,
					["n"] = 1500,
					["rows"] = {
						{
							["ctx"] = "loot",
							["delta"] = 135,
							["seq"] = 9,
							["t"] = 1798357354,
							["total"] = 1234702,
							["zone"] = "西部荒野",
						}, -- [1]
						{
							["ctx"] = "loot",
							["delta"] = 507,
							["seq"] = 13,
							["t"] = 1798357359,
							["total"] = 1235209,
							["zone"] = "西部荒野",
						}, -- [2]
						{
							["ctx"] = "loot",
							["delta"] = 294,
							["seq"] = 14,
							["t"] = 1798357365,
							["total"] = 1235503,
							["zone"] = "西部荒野",
						}, -- [3]
						{
							["ctx"] = "loot",
							["delta"] = 12227,
							["seq"] = 15,
							["t"] = 1798357372,
							["total"] = 1247730,
							["zone"] = "西部荒野",
						}, -- [4]
						{
							["ctx"] = "quest",
							["delta"] = 500,
							["seq"] = 20,
							["t"] = 1798357388,
							["total"] = 1248230,
							["zone"] = "西部荒野",
						}, -- [5]
						{
							["ctx"] = "repair",
							["delta"] = -2345,
							["seq"] = 24,
							["t"] = 1798357394,
							["total"] = 1245885,
							["zone"] = "西部荒野",
						}, -- [6]
						{
							["ctx"] = "vendor",
							["delta"] = -25,
							["seq"] = 26,
							["t"] = 1798357395,
							["total"] = 1245860,
							["zone"] = "西部荒野",
						}, -- [7]
						{
							["ctx"] = "mail",
							["delta"] = 950,
							["seq"] = 27,
							["t"] = 1798357402,
							["total"] = 1246810,
							["zone"] = "西部荒野",
						}, -- [8]
						{
							["ctx"] = "auction",
							["delta"] = -100,
							["seq"] = 32,
							["t"] = 1798357408,
							["total"] = 1246710,
							["zone"] = "西部荒野",
						}, -- [9]
						{
							["ctx"] = "trade",
							["delta"] = 5000,
							["seq"] = 35,
							["t"] = 1798357410,
							["total"] = 1251710,
							["zone"] = "西部荒野",
						}, -- [10]
						{
							["ctx"] = "trade",
							["delta"] = -3200,
							["seq"] = 36,
							["t"] = 1798357415,
							["total"] = 1248510,
							["zone"] = "西部荒野",
						}, -- [11]
					},
				},
				["quest"] = {
					["head"] = 5,
					["n"] = 800,
					["rows"] = {
						{
							["ev"] = "complete",
							["id"] = 9,
							["level"] = 14,
							["seq"] = 18,
							["t"] = 1798357387,
							["title"] = "清除平原",
						}, -- [1]
						{
							["ev"] = "turnin",
							["id"] = 22,
							["level"] = 15,
							["money"] = 500,
							["seq"] = 19,
							["t"] = 1798357388,
							["title"] = "终于安全了",
							["xp"] = 1200,
						}, -- [2]
						{
							["ev"] = "accept",
							["id"] = 60,
							["seq"] = 22,
							["t"] = 1798357390,
							["title"] = "狼的威胁",
						}, -- [3]
						{
							["ev"] = "abandon",
							["id"] = 151,
							["level"] = 16,
							["seq"] = 23,
							["t"] = 1798357391,
							["title"] = "护送尼古拉",
						}, -- [4]
					},
				},
				["rep"] = {
					["head"] = 6,
					["n"] = 1000,
					["rows"] = {
						{
							["delta"] = 5,
							["id"] = 529,
							["name"] = "银色黎明",
							["seq"] = 4,
							["t"] = 1798357338,
						}, -- [1]
						{
							["delta"] = 5,
							["id"] = 529,
							["name"] = "银色黎明",
							["seq"] = 5,
							["t"] = 1798357339,
						}, -- [2]
						{
							["delta"] = 5,
							["id"] = 529,
							["name"] = "银色黎明",
							["seq"] = 6,
							["t"] = 1798357340,
						}, -- [3]
						{
							["delta"] = 5,
							["id"] = 529,
							["name"] = "银色黎明",
							["seq"] = 7,
							["t"] = 1798357341,
						}, -- [4]
						{
							["delta"] = 250,
							["id"] = 72,
							["name"] = "暴风城",
							["seq"] = 17,
							["standing"] = 6,
							["t"] = 1798357385,
							["value"] = 12000,
						}, -- [5]
					},
				},
				["session"] = {
					["head"] = 4,
					["n"] = 200,
					["rows"] = {
						{
							["ev"] = "login",
							["level"] = 59,
							["money"] = 1234567,
							["seq"] = 2,
							["t"] = 1798357200,
							["xp"] = 50000,
							["zone"] = "西部荒野",
						}, -- [1]
						{
							["ev"] = "reload",
							["level"] = 60,
							["money"] = 1248510,
							["played"] = 864000,
							["seq"] = 52,
							["t"] = 1798357524,
							["xp"] = 100,
							["zone"] = "西部荒野",
						}, -- [2]
						{
							["ev"] = "logout",
							["level"] = 60,
							["money"] = 1248510,
							["played"] = 864000,
							["seq"] = 53,
							["t"] = 1798357667,
							["xp"] = 100,
							["zone"] = "西部荒野",
						}, -- [3]
					},
				},
				["skillup"] = {
					["head"] = 2,
					["n"] = 1000,
					["rows"] = {
						{
							["from"] = 270,
							["seq"] = 16,
							["skill"] = "急救",
							["t"] = 1798357385,
							["to"] = 271,
						}, -- [1]
					},
				},
				["xp"] = {
					["head"] = 4,
					["n"] = 1000,
					["rows"] = {
						{
							["ctx"] = "kill",
							["delta"] = 150,
							["level"] = 59,
							["rested"] = 75,
							["seq"] = 10,
							["t"] = 1798357354,
							["zone"] = "西部荒野",
						}, -- [1]
						{
							["ctx"] = "quest",
							["delta"] = 1200,
							["level"] = 59,
							["seq"] = 21,
							["t"] = 1798357388,
							["zone"] = "西部荒野",
						}, -- [2]
						{
							["ctx"] = "other",
							["delta"] = 158550,
							["level"] = 60,
							["seq"] = 51,
							["t"] = 1798357516,
							["zone"] = "西部荒野",
						}, -- [3]
					},
				},
				["zone"] = {
					["head"] = 10,
					["n"] = 1000,
					["rows"] = {
						{
							["mapID"] = 1436,
							["seq"] = 1,
							["subzone"] = "哨兵岗",
							["t"] = 1798357200,
							["zone"] = "西部荒野",
						}, -- [1]
						{
							["mapID"] = 1436,
							["seq"] = 37,
							["subzone"] = "贸易区",
							["t"] = 1798357439,
							["zone"] = "西部荒野",
						}, -- [2]
						{
							["mapID"] = 1436,
							["seq"] = 38,
							["subzone"] = "哨兵岗",
							["t"] = 1798357446,
							["zone"] = "西部荒野",
						}, -- [3]
						{
							["mapID"] = 1436,
							["seq"] = 39,
							["t"] = 1798357453,
							["zone"] = "西部荒野",
						}, -- [4]
						{
							["mapID"] = 1436,
							["seq"] = 40,
							["subzone"] = "哨兵岗",
							["t"] = 1798357467,
							["zone"] = "西部荒野",
						}, -- [5]
						{
							["mapID"] = 1436,
							["seq"] = 41,
							["t"] = 1798357485,
							["zone"] = "西部荒野",
						}, -- [6]
						{
							["mapID"] = 1436,
							["seq"] = 42,
							["subzone"] = "哨兵岗",
							["t"] = 1798357493,
							["zone"] = "西部荒野",
						}, -- [7]
						{
							["mapID"] = 291,
							["seq"] = 43,
							["t"] = 1798357500,
							["zone"] = "死亡矿井",
						}, -- [8]
						{
							["mapID"] = 1436,
							["seq"] = 48,
							["subzone"] = "哨兵岗",
							["t"] = 1798357516,
							["zone"] = "西部荒野",
						}, -- [9]
					},
				},
			},
			["meta"] = {
				["class"] = "PRIEST",
				["faction"] = "Alliance",
				["firstSeen"] = 1798357200,
				["lastLogout"] = 1798357667,
				["lastSeen"] = 1798357667,
				["level"] = 60,
				["locale"] = "zhCN",
				["name"] = "莱恩",
				["portal"] = "CN",
				["race"] = "Human",
				["realm"] = "无尽之海",
				["region"] = 5,
			},
			["seq"] = 53,
			["snap"] = {
				["achievements"] = {
					["c"] = 1798357220,
					["d"] = {
						["categories"] = {
							[15201] = {
								["done"] = 1,
								["name"] = "传承挑战",
								["total"] = 2,
							},
							[15202] = {
								["done"] = 1,
								["name"] = "冒险",
								["total"] = 1,
							},
						},
						["done"] = 2,
						["earned"] = {
							[40001] = {
								["date"] = "2026-12-20",
								["n"] = "初入传承",
								["pts"] = 10,
							},
							[40100] = {
								["date"] = "2026-11-03",
								["n"] = "旅行者",
								["pts"] = 5,
							},
						},
						["points"] = 15,
						["total"] = 3,
					},
					["t"] = 1798357544,
				},
				["actionbars"] = {
					["c"] = 1798357203,
					["d"] = {
						["bindings"] = {
							{
								["cmd"] = "ACTIONBUTTON1",
								["key"] = "1",
							}, -- [1]
							{
								["cmd"] = "ACTIONBUTTON2",
								["key"] = "2",
							}, -- [2]
							{
								["cmd"] = "ACTIONBUTTON2",
								["key"] = "SHIFT-2",
							}, -- [3]
						},
						["macros"] = {
							{
								["global"] = true,
								["icon"] = 136243,
								["id"] = 1,
								["n"] = "喊话",
							}, -- [1]
							{
								["global"] = false,
								["icon"] = 135913,
								["id"] = 121,
								["n"] = "治疗",
							}, -- [2]
						},
						["slots"] = {
							{
								["id"] = 10894,
								["slot"] = 1,
								["sub"] = "spell",
								["type"] = "spell",
							}, -- [1]
							{
								["id"] = 121,
								["slot"] = 2,
								["type"] = "macro",
							}, -- [2]
							{
								["id"] = 858,
								["slot"] = 13,
								["type"] = "item",
							}, -- [3]
						},
					},
					["t"] = 1798357527,
				},
				["auctions"] = {
					["c"] = 1798357405,
					["d"] = {
						["house"] = "faction",
						["listings"] = {
							{
								["buyout"] = 500,
								["count"] = 10,
								["id"] = 2589,
								["timeLeft"] = 2,
							}, -- [1]
						},
					},
					["t"] = 1798357405,
				},
				["auras"] = {
					["c"] = 1798357203,
					["d"] = {
						["buffs"] = {
							{
								["dur"] = 1800,
								["id"] = 10938,
								["left"] = 1373,
								["n"] = "真言术：韧",
								["self"] = true,
							}, -- [1]
							{
								["dur"] = 3600,
								["id"] = 23028,
								["left"] = 2673,
								["n"] = "奇特的术法",
								["self"] = false,
							}, -- [2]
						},
						["debuffs"] = {
							{
								["dur"] = 15,
								["id"] = 6788,
								["left"] = 0,
								["n"] = "虚弱灵魂",
								["self"] = true,
							}, -- [1]
						},
					},
					["t"] = 1798357527,
				},
				["bags"] = {
					["c"] = 1798357416,
					["d"] = {
						["bags"] = {
							{
								["bag"] = 0,
								["family"] = 0,
								["free"] = 10,
								["items"] = {
									{
										["bound"] = true,
										["count"] = 1,
										["id"] = 6948,
										["q"] = 1,
										["slot"] = 1,
									}, -- [1]
									{
										["count"] = 20,
										["id"] = 2589,
										["q"] = 1,
										["slot"] = 2,
									}, -- [2]
									{
										["count"] = 7,
										["id"] = 2589,
										["q"] = 1,
										["slot"] = 3,
									}, -- [3]
									{
										["count"] = 5,
										["id"] = 858,
										["q"] = 1,
										["slot"] = 5,
									}, -- [4]
									{
										["count"] = 20,
										["id"] = 159,
										["q"] = 1,
										["slot"] = 6,
									}, -- [5]
									{
										["count"] = 3,
										["id"] = 2770,
										["q"] = 1,
										["slot"] = 7,
									}, -- [6]
								},
								["size"] = 16,
							}, -- [1]
							{
								["bag"] = 1,
								["family"] = 0,
								["free"] = 13,
								["items"] = {
									{
										["count"] = 12,
										["id"] = 2770,
										["q"] = 1,
										["slot"] = 1,
									}, -- [1]
								},
								["size"] = 14,
							}, -- [2]
							{
								["bag"] = 2,
								["family"] = 0,
								["free"] = 14,
								["items"] = {
								},
								["size"] = 14,
							}, -- [3]
						},
						["money"] = 1248510,
					},
					["t"] = 1798357528,
				},
				["bank"] = {
					["c"] = 1798357396,
					["d"] = {
						["bags"] = {
							{
								["bag"] = 6,
								["family"] = 0,
								["free"] = 96,
								["items"] = {
									{
										["count"] = 20,
										["id"] = 2840,
										["q"] = 1,
										["slot"] = 1,
									}, -- [1]
									{
										["count"] = 3,
										["id"] = 7076,
										["q"] = 2,
										["slot"] = 4,
									}, -- [2]
								},
								["size"] = 98,
							}, -- [1]
							{
								["bag"] = 7,
								["family"] = 0,
								["free"] = 97,
								["items"] = {
									{
										["count"] = 1,
										["id"] = 4245,
										["q"] = 1,
										["slot"] = 10,
									}, -- [1]
								},
								["size"] = 98,
							}, -- [2]
						},
						["openedAt"] = 1798357395,
						["purchasedSlots"] = 2,
					},
					["t"] = 1798357398,
				},
				["collections"] = {
					["c"] = 1798357203,
					["d"] = {
						["counts"] = {
							["mounts"] = 2,
							["pets"] = 7,
							["petsTotal"] = 40,
						},
						["mounts"] = {
							{
								["id"] = 6,
								["n"] = "棕色马",
								["spell"] = 600,
							}, -- [1]
							{
								["id"] = 11,
								["n"] = "白色战马",
								["spell"] = 1100,
							}, -- [2]
						},
					},
					["t"] = 1798357528,
				},
				["currencies"] = {
					["c"] = 1798357203,
					["d"] = {
						["list"] = {
							{
								["id"] = 4225,
								["name"] = "传承",
								["qty"] = 3,
							}, -- [1]
							{
								["id"] = 1901,
								["max"] = 75000,
								["name"] = "荣誉点数",
								["qty"] = 1500,
							}, -- [2]
						},
					},
					["t"] = 1798357528,
				},
				["equipment"] = {
					["c"] = 1798357393,
					["d"] = {
						["canRepair"] = true,
						["repairCost"] = 2345,
						["slots"] = {
							{
								["dur"] = {
									["cur"] = 45,
									["max"] = 60,
								},
								["ench"] = 2588,
								["id"] = 16693,
								["l"] = 59,
								["n"] = "虔诚之冠",
								["q"] = 3,
								["s"] = "item:16693:2588",
								["slot"] = 1,
							}, -- [1]
							{
								["dur"] = {
									["cur"] = 80,
									["max"] = 100,
								},
								["id"] = 16690,
								["l"] = 63,
								["n"] = "虔诚长袍",
								["q"] = 3,
								["slot"] = 5,
							}, -- [2]
							{
								["dur"] = {
									["cur"] = 30,
									["max"] = 35,
								},
								["id"] = 16692,
								["l"] = 52,
								["n"] = "虔诚手套",
								["q"] = 3,
								["slot"] = 10,
							}, -- [3]
							{
								["dur"] = {
									["cur"] = 70,
									["max"] = 75,
								},
								["id"] = 15942,
								["l"] = 30,
								["n"] = "魔法之锤",
								["q"] = 2,
								["s"] = "item:15942:0:0:0:0:0:1199",
								["sfx"] = 1199,
								["slot"] = 16,
							}, -- [4]
							{
								["dur"] = {
									["cur"] = 40,
									["max"] = 40,
								},
								["id"] = 5240,
								["l"] = 23,
								["n"] = "火焰魔杖",
								["q"] = 2,
								["slot"] = 18,
							}, -- [5]
						},
					},
					["t"] = 1798357528,
				},
				["exploration"] = {
					["c"] = 1798357501,
					["d"] = {
						["maps"] = {
							[291] = {
								["explored"] = {
								},
								["name"] = "死亡矿井",
								["t"] = 1798357501,
							},
							[1436] = {
								["explored"] = {
									270553, -- [1]
									270554, -- [2]
									270560, -- [3]
								},
								["name"] = "西部荒野",
								["t"] = 1798357203,
							},
						},
					},
					["t"] = 1798357528,
				},
				["group"] = {
					["c"] = 1798357425,
					["d"] = {
						["inGroup"] = true,
						["raid"] = false,
						["role"] = "HEALER",
						["size"] = 5,
					},
					["t"] = 1798357528,
				},
				["guildbank"] = {
					["c"] = 1798357423,
					["d"] = {
						["guild"] = "测试公会",
						["tabs"] = {
							{
								["index"] = 1,
								["items"] = {
									{
										["count"] = 20,
										["id"] = 2589,
										["slot"] = 2,
									}, -- [1]
									{
										["count"] = 5,
										["id"] = 2770,
										["slot"] = 7,
									}, -- [2]
								},
								["name"] = "材料",
								["t"] = 1798357423,
							}, -- [1]
						},
					},
					["t"] = 1798357423,
				},
				["legacy"] = {
					["c"] = 1798357203,
					["d"] = {
						["points"] = {
							["available"] = 3,
							["cap"] = 30,
							["spent"] = 6,
						},
						["trees"] = {
							{
								["id"] = 1187,
								["name"] = "专业",
								["nodes"] = {
									{
										["id"] = 20001,
										["max"] = 3,
										["name"] = "法术21101",
										["rank"] = 2,
										["spell"] = 21101,
									}, -- [1]
									{
										["id"] = 20002,
										["max"] = 3,
										["name"] = "法术21102",
										["rank"] = 0,
										["spell"] = 21102,
									}, -- [2]
								},
								["spent"] = 2,
							}, -- [1]
							{
								["id"] = 1188,
								["name"] = "冒险",
								["nodes"] = {
									{
										["id"] = 20011,
										["max"] = 3,
										["name"] = "法术21111",
										["rank"] = 1,
										["spell"] = 21111,
									}, -- [1]
								},
								["spent"] = 1,
							}, -- [2]
							{
								["id"] = 1189,
								["name"] = "充裕",
								["nodes"] = {
									{
										["id"] = 20021,
										["max"] = 3,
										["name"] = "法术21121",
										["rank"] = 3,
										["spell"] = 21121,
									}, -- [1]
									{
										["id"] = 20022,
										["max"] = 3,
										["name"] = "法术21122",
										["rank"] = 0,
										["spell"] = 21122,
									}, -- [2]
								},
								["spent"] = 3,
							}, -- [3]
						},
					},
					["t"] = 1798357528,
				},
				["lockouts"] = {
					["c"] = 1798357507,
					["d"] = {
						["list"] = {
							{
								["bosses"] = {
									{
										["killed"] = true,
										["n"] = "艾德温·范克里夫",
									}, -- [1]
								},
								["diff"] = 1,
								["diffName"] = "普通",
								["lockId"] = 12345,
								["maxPlayers"] = 5,
								["name"] = "死亡矿井",
								["raid"] = false,
								["resetAt"] = 1798364726,
							}, -- [1]
						},
					},
					["t"] = 1798357526,
				},
				["mail"] = {
					["c"] = 1798357400,
					["d"] = {
						["mails"] = {
							{
								["auctionResult"] = {
									["bid"] = 1000,
									["buyout"] = 1000,
									["deposit"] = 30,
									["fee"] = 50,
									["item"] = "亚麻布",
									["type"] = "seller",
								},
								["days"] = 29.5,
								["idx"] = 1,
								["kind"] = "auction",
								["money"] = 950,
								["title"] = "拍卖成功：亚麻布",
							}, -- [1]
							{
								["days"] = 3,
								["idx"] = 2,
								["items"] = {
									{
										["count"] = 20,
										["id"] = 2840,
									}, -- [1]
								},
								["kind"] = "own",
								["ownAlt"] = "莱娜",
							}, -- [2]
							{
								["days"] = 2,
								["idx"] = 3,
								["kind"] = "player",
								["money"] = 100,
							}, -- [3]
							{
								["days"] = 30,
								["idx"] = 4,
								["items"] = {
									{
										["count"] = 2,
										["id"] = 858,
									}, -- [1]
								},
								["kind"] = "npc",
							}, -- [4]
						},
						["shown"] = 4,
						["total"] = 4,
					},
					["t"] = 1798357400,
				},
				["merchants"] = {
					["c"] = 1798357393,
					["d"] = {
						["npcs"] = {
							[5512] = {
								["items"] = {
									{
										["count"] = 5,
										["id"] = 159,
										["price"] = 25,
									}, -- [1]
									{
										["count"] = 1,
										["id"] = 2581,
										["price"] = 120,
									}, -- [2]
									{
										["count"] = 1,
										["id"] = 4245,
										["price"] = 2000,
										["stock"] = 3,
									}, -- [3]
								},
								["name"] = "商人凯特",
								["t"] = 1798357393,
							},
						},
					},
					["t"] = 1798357393,
				},
				["played"] = {
					["c"] = 1798357517,
					["d"] = {
						["level"] = 3600,
						["total"] = 864000,
					},
					["t"] = 1798357517,
				},
				["player"] = {
					["c"] = 1798357516,
					["d"] = {
						["build"] = {
							["build"] = "65432",
							["interface"] = 16001,
							["version"] = "1.60.1",
						},
						["class"] = "PRIEST",
						["className"] = "牧师",
						["dead"] = false,
						["faction"] = "Alliance",
						["ghost"] = false,
						["guid"] = "Player-4701-0A1B2C3D",
						["guild"] = {
							["name"] = "测试公会",
							["rank"] = "会员",
							["rankIndex"] = 3,
						},
						["instance"] = {
							["type"] = "none",
						},
						["level"] = 60,
						["locale"] = "zhCN",
						["mapID"] = 1436,
						["money"] = 1248510,
						["name"] = "莱恩",
						["portal"] = "CN",
						["race"] = "Human",
						["raceName"] = "人类",
						["realm"] = "无尽之海",
						["region"] = 5,
						["rested"] = 2925,
						["resting"] = false,
						["sex"] = 3,
						["subzone"] = "哨兵岗",
						["xp"] = 100,
						["xpMax"] = 0,
						["zone"] = "西部荒野",
					},
					["t"] = 1798357528,
				},
				["position"] = {
					["c"] = 1798357534,
					["d"] = {
						["mapID"] = 1436,
						["subzone"] = "哨兵岗",
						["x"] = 60,
						["y"] = 50,
						["zone"] = "西部荒野",
					},
					["t"] = 1798357534,
				},
				["prof.急救"] = {
					["c"] = 1798357409,
					["d"] = {
						["max"] = 300,
						["name"] = "急救",
						["rank"] = 270,
						["recipes"] = {
							{
								["avail"] = 3,
								["cat"] = 1,
								["item"] = 2580,
								["name"] = "亚麻绷带",
								["reagents"] = {
									{
										["count"] = 1,
										["id"] = 2589,
										["n"] = "亚麻布",
									}, -- [1]
								},
								["spell"] = 3275,
								["type"] = "trivial",
							}, -- [1]
							{
								["avail"] = 3,
								["cat"] = 1,
								["item"] = 2581,
								["name"] = "厚亚麻绷带",
								["reagents"] = {
									{
										["count"] = 2,
										["id"] = 2589,
										["n"] = "亚麻布",
									}, -- [1]
								},
								["spell"] = 3276,
								["type"] = "trivial",
							}, -- [2]
						},
					},
					["t"] = 1798357409,
				},
				["pvp"] = {
					["c"] = 1798357203,
					["d"] = {
						["honor"] = 1500,
						["honorMax"] = 75000,
						["kills"] = {
							["lifetime"] = 340,
							["today"] = 2,
							["week"] = 12,
							["yesterday"] = 5,
						},
						["rank"] = 7,
						["rankName"] = "上士",
						["rankProgress"] = 0.457,
					},
					["t"] = 1798357528,
				},
				["quests"] = {
					["c"] = 1798357533,
					["d"] = {
						["entries"] = {
							{
								["complete"] = true,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 9,
								["level"] = 14,
								["objectives"] = {
									{
										["done"] = true,
										["have"] = 10,
										["need"] = 10,
										["text"] = "哀号狗头人：7/10",
										["type"] = "monster",
									}, -- [1]
								},
								["title"] = "清除平原",
							}, -- [1]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 60,
								["level"] = 15,
								["objectives"] = {
								},
								["title"] = "狼的威胁",
							}, -- [2]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1001,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段1",
							}, -- [3]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1002,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段2",
							}, -- [4]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1003,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段3",
							}, -- [5]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1004,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段4",
							}, -- [6]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1005,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段5",
							}, -- [7]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1006,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段6",
							}, -- [8]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1007,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段7",
							}, -- [9]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1008,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段8",
							}, -- [10]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1009,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段9",
							}, -- [11]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1010,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段10",
							}, -- [12]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1011,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段11",
							}, -- [13]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1012,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段12",
							}, -- [14]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1013,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段13",
							}, -- [15]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1014,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段14",
							}, -- [16]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1015,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段15",
							}, -- [17]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1016,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段16",
							}, -- [18]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1017,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段17",
							}, -- [19]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1018,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段18",
							}, -- [20]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1019,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段19",
							}, -- [21]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1020,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段20",
							}, -- [22]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1021,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段21",
							}, -- [23]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1022,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段22",
							}, -- [24]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1023,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段23",
							}, -- [25]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1024,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段24",
							}, -- [26]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1025,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段25",
							}, -- [27]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1026,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段26",
							}, -- [28]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1027,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段27",
							}, -- [29]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1028,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段28",
							}, -- [30]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1029,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段29",
							}, -- [31]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1030,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段30",
							}, -- [32]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1031,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段31",
							}, -- [33]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1032,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段32",
							}, -- [34]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1033,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段33",
							}, -- [35]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1034,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段34",
							}, -- [36]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1035,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段35",
							}, -- [37]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1036,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段36",
							}, -- [38]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1037,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段37",
							}, -- [39]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1038,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段38",
							}, -- [40]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1039,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段39",
							}, -- [41]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1040,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段40",
							}, -- [42]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1041,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段41",
							}, -- [43]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1042,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段42",
							}, -- [44]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1043,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段43",
							}, -- [45]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1044,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段44",
							}, -- [46]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1045,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段45",
							}, -- [47]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1046,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段46",
							}, -- [48]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1047,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段47",
							}, -- [49]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1048,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段48",
							}, -- [50]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1049,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段49",
							}, -- [51]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1050,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段50",
							}, -- [52]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1051,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段51",
							}, -- [53]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1052,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段52",
							}, -- [54]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1053,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段53",
							}, -- [55]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1054,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段54",
							}, -- [56]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1055,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段55",
							}, -- [57]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1056,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段56",
							}, -- [58]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1057,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段57",
							}, -- [59]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1058,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段58",
							}, -- [60]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1059,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段59",
							}, -- [61]
							{
								["complete"] = false,
								["failed"] = false,
								["group"] = 0,
								["header"] = "西部荒野",
								["id"] = 1060,
								["level"] = 60,
								["objectives"] = {
									{
										["done"] = false,
										["have"] = 0,
										["need"] = 10,
										["text"] = "收集材料：0/10",
										["type"] = "item",
									}, -- [1]
								},
								["title"] = "长长的任务名称用来测试分段60",
							}, -- [62]
						},
					},
					["t"] = 1798357533,
				},
				["questsDone"] = {
					["c"] = 1798357534,
					["d"] = {
						["ids"] = {
							1, -- [1]
							2, -- [2]
							5, -- [3]
							7, -- [4]
							783, -- [5]
						},
					},
					["t"] = 1798357534,
				},
				["reputation"] = {
					["c"] = 1798357203,
					["d"] = {
						["factions"] = {
							{
								["header"] = "联盟",
								["id"] = 72,
								["max"] = 21000,
								["min"] = 9000,
								["name"] = "暴风城",
								["standing"] = 6,
								["value"] = 12000,
							}, -- [1]
							{
								["header"] = "联盟",
								["id"] = 47,
								["max"] = 9000,
								["min"] = 3000,
								["name"] = "铁炉堡",
								["standing"] = 5,
								["value"] = 4500,
								["watched"] = true,
							}, -- [2]
							{
								["atWar"] = true,
								["header"] = "其他",
								["id"] = 1111,
								["max"] = -6000,
								["min"] = -42000,
								["name"] = "卡奈利恩小组",
								["standing"] = 1,
								["value"] = -30000,
							}, -- [3]
						},
					},
					["t"] = 1798357528,
				},
				["skills"] = {
					["c"] = 1798357386,
					["d"] = {
						["lines"] = {
							{
								["header"] = true,
								["name"] = "专业技能",
							}, -- [1]
							{
								["kind"] = "profession",
								["max"] = 300,
								["name"] = "裁缝",
								["rank"] = 225,
							}, -- [2]
							{
								["kind"] = "profession",
								["max"] = 225,
								["name"] = "采矿",
								["rank"] = 150,
							}, -- [3]
							{
								["header"] = true,
								["name"] = "辅助技能",
							}, -- [4]
							{
								["kind"] = "secondary",
								["max"] = 300,
								["name"] = "急救",
								["rank"] = 271,
							}, -- [5]
							{
								["kind"] = "riding",
								["max"] = 75,
								["name"] = "骑术",
								["rank"] = 75,
							}, -- [6]
							{
								["header"] = true,
								["name"] = "武器技能",
							}, -- [7]
							{
								["kind"] = "weapon",
								["max"] = 295,
								["mod"] = 5,
								["name"] = "锤",
								["rank"] = 290,
							}, -- [8]
							{
								["header"] = true,
								["name"] = "语言",
							}, -- [9]
							{
								["kind"] = "language",
								["max"] = 300,
								["name"] = "通用语",
								["rank"] = 300,
							}, -- [10]
						},
					},
					["t"] = 1798357528,
				},
				["spellbook"] = {
					["c"] = 1798357203,
					["d"] = {
						["tabs"] = {
							{
								["name"] = "通用",
								["spells"] = {
									{
										["id"] = 6603,
										["n"] = "攻击",
									}, -- [1]
									{
										["id"] = 2479,
										["n"] = "荣誉点数",
										["passive"] = true,
									}, -- [2]
								},
							}, -- [1]
							{
								["name"] = "暗影魔法",
								["spells"] = {
									{
										["id"] = 10894,
										["n"] = "暗言术：痛",
										["rank"] = "等级 8",
									}, -- [1]
									{
										["id"] = 15473,
										["n"] = "暗影形态",
									}, -- [2]
								},
							}, -- [2]
						},
					},
					["t"] = 1798357528,
				},
				["stats"] = {
					["c"] = 1798357203,
					["d"] = {
						["armor"] = 1250,
						["attrs"] = {
							["agi"] = {
								["base"] = 50,
								["eff"] = 80,
							},
							["int"] = {
								["base"] = 60,
								["eff"] = 90,
							},
							["spi"] = {
								["base"] = 65,
								["eff"] = 95,
							},
							["sta"] = {
								["base"] = 55,
								["eff"] = 85,
							},
							["str"] = {
								["base"] = 45,
								["eff"] = 75,
							},
						},
						["def"] = {
							["block"] = 0,
							["defense"] = 300,
							["dodge"] = 3.1,
							["parry"] = 0,
						},
						["hp"] = 3500,
						["melee"] = {
							["ap"] = 130,
							["crit"] = 5.25,
							["hit"] = 0,
							["speed"] = {
								["main"] = 2.6,
							},
						},
						["mp"] = 5200,
						["ranged"] = {
							["ap"] = 30,
							["crit"] = 5.25,
							["hit"] = 0,
						},
						["regen"] = {
							["base"] = 12.5,
							["casting"] = 3.75,
						},
						["resist"] = {
							["arcane"] = 30,
							["fire"] = 10,
							["frost"] = 20,
							["holy"] = 5,
							["nature"] = 15,
							["shadow"] = 25,
						},
						["spell"] = {
							["crit"] = {
								["arcane"] = 6.7,
								["fire"] = 6.3,
								["frost"] = 6.5,
								["holy"] = 6.2,
								["nature"] = 6.4,
								["shadow"] = 6.6,
							},
							["dmg"] = {
								["arcane"] = 300,
								["fire"] = 300,
								["frost"] = 300,
								["holy"] = 300,
								["nature"] = 300,
								["shadow"] = 420,
							},
							["heal"] = 650,
							["hit"] = 3,
						},
					},
					["t"] = 1798357528,
				},
				["talents"] = {
					["c"] = 1798357203,
					["d"] = {
						["activeGroup"] = 1,
						["groups"] = {
							{
								["group"] = 1,
								["trees"] = {
									{
										["name"] = "戒律",
										["nodes"] = {
											{
												["col"] = 1,
												["id"] = 9001,
												["max"] = 5,
												["name"] = "法术10101",
												["rank"] = 5,
												["spell"] = 10101,
												["tier"] = 1,
											}, -- [1]
											{
												["col"] = 2,
												["id"] = 9002,
												["max"] = 5,
												["name"] = "法术10102",
												["rank"] = 3,
												["spell"] = 10102,
												["tier"] = 2,
											}, -- [2]
											{
												["col"] = 3,
												["id"] = 9003,
												["max"] = 5,
												["name"] = "法术10103",
												["rank"] = 0,
												["spell"] = 10103,
												["tier"] = 3,
											}, -- [3]
										},
										["spent"] = 8,
									}, -- [1]
									{
										["name"] = "神圣",
										["nodes"] = {
											{
												["col"] = 1,
												["id"] = 9004,
												["max"] = 5,
												["name"] = "法术10104",
												["rank"] = 2,
												["spell"] = 10104,
												["tier"] = 1,
											}, -- [1]
											{
												["col"] = 2,
												["id"] = 9005,
												["max"] = 5,
												["name"] = "法术10105",
												["rank"] = 0,
												["spell"] = 10105,
												["tier"] = 2,
											}, -- [2]
											{
												["col"] = 3,
												["id"] = 9006,
												["max"] = 5,
												["name"] = "法术10106",
												["rank"] = 0,
												["spell"] = 10106,
												["tier"] = 3,
											}, -- [3]
										},
										["spent"] = 2,
									}, -- [2]
									{
										["name"] = "暗影",
										["nodes"] = {
											{
												["col"] = 1,
												["id"] = 9007,
												["max"] = 5,
												["name"] = "法术10107",
												["rank"] = 5,
												["spell"] = 10107,
												["tier"] = 1,
											}, -- [1]
											{
												["col"] = 2,
												["id"] = 9008,
												["max"] = 5,
												["name"] = "法术10108",
												["rank"] = 5,
												["spell"] = 10108,
												["tier"] = 2,
											}, -- [2]
											{
												["col"] = 3,
												["id"] = 9009,
												["max"] = 5,
												["name"] = "法术10109",
												["rank"] = 1,
												["spell"] = 10109,
												["tier"] = 3,
											}, -- [3]
										},
										["spent"] = 11,
									}, -- [3]
								},
							}, -- [1]
						},
						["numGroups"] = 1,
						["unspent"] = 0,
					},
					["t"] = 1798357528,
				},
				["titles"] = {
					["c"] = 1798357203,
					["d"] = {
						["current"] = 42,
						["known"] = {
							{
								["id"] = 5,
								["name"] = "上士",
							}, -- [1]
							{
								["id"] = 42,
								["name"] = "大学士",
							}, -- [2]
						},
					},
					["t"] = 1798357528,
				},
				["travel"] = {
					["c"] = 1798357422,
					["d"] = {
						["bind"] = "暗夜港",
						["hearthCD"] = {
							["left"] = 0,
							["ready"] = true,
						},
						["taxi"] = {
							{
								["known"] = true,
								["name"] = "哨兵岗，西部荒野",
								["x"] = 56,
								["y"] = 52,
							}, -- [1]
							{
								["known"] = false,
								["name"] = "暗夜港，暗影宫堡",
								["x"] = 40,
								["y"] = 10,
							}, -- [2]
						},
						["taxiMap"] = 1436,
					},
					["t"] = 1798357528,
				},
			},
		},
		["Player-4701-0A1B2C40"] = {
			["hist"] = {
				["session"] = {
					["head"] = 3,
					["n"] = 200,
					["rows"] = {
						{
							["ev"] = "login",
							["level"] = 20,
							["money"] = 4000,
							["seq"] = 1,
							["t"] = 1798267200,
						}, -- [1]
						{
							["ev"] = "logout",
							["level"] = 20,
							["money"] = 5000,
							["seq"] = 2,
							["t"] = 1798270800,
						}, -- [2]
					},
				},
			},
			["meta"] = {
				["class"] = "MAGE",
				["faction"] = "Alliance",
				["firstSeen"] = 1798098000,
				["lastLogout"] = 1798270800,
				["lastSeen"] = 1798270800,
				["level"] = 20,
				["locale"] = "zhCN",
				["name"] = "莱娜",
				["portal"] = "CN",
				["race"] = "Human",
				["realm"] = "无尽之海",
				["region"] = 5,
			},
			["seq"] = 2,
			["snap"] = {
				["player"] = {
					["c"] = 1798270800,
					["d"] = {
						["level"] = 20,
						["money"] = 5000,
						["name"] = "莱娜",
						["realm"] = "无尽之海",
					},
					["t"] = 1798270800,
				},
			},
		},
	},
	["install"] = "a1b2c3d4e5f6",
	["items"] = {
		[159] = {
			["b"] = 0,
			["k"] = 20,
			["l"] = 5,
			["n"] = "清凉的泉水",
			["p"] = 1,
			["q"] = 1,
			["r"] = 1,
			["s"] = "食物和饮料",
			["seen"] = 1798357528,
			["t"] = "消耗品",
		},
		[858] = {
			["b"] = 0,
			["k"] = 5,
			["l"] = 13,
			["n"] = "次级治疗药水",
			["p"] = 5,
			["q"] = 1,
			["r"] = 3,
			["s"] = "药水",
			["seen"] = 1798357528,
			["t"] = "消耗品",
		},
		[2580] = {
			["b"] = 0,
			["k"] = 20,
			["l"] = 5,
			["n"] = "亚麻绷带",
			["p"] = 5,
			["q"] = 1,
			["r"] = 0,
			["s"] = "绷带",
			["seen"] = 1798357409,
			["t"] = "消耗品",
		},
		[2581] = {
			["b"] = 0,
			["k"] = 20,
			["l"] = 13,
			["n"] = "厚亚麻绷带",
			["p"] = 20,
			["q"] = 1,
			["r"] = 0,
			["s"] = "绷带",
			["seen"] = 1798357393,
			["t"] = "消耗品",
		},
		[2589] = {
			["b"] = 0,
			["k"] = 20,
			["l"] = 5,
			["n"] = "亚麻布",
			["p"] = 13,
			["q"] = 1,
			["r"] = 0,
			["s"] = "布料",
			["seen"] = 1798357528,
			["t"] = "商品",
		},
		[2770] = {
			["b"] = 0,
			["k"] = 20,
			["l"] = 5,
			["n"] = "铜矿石",
			["p"] = 5,
			["q"] = 1,
			["r"] = 0,
			["s"] = "金属和矿石",
			["seen"] = 1798357528,
			["t"] = "商品",
		},
		[2840] = {
			["b"] = 0,
			["k"] = 20,
			["l"] = 5,
			["n"] = "铜锭",
			["p"] = 10,
			["q"] = 1,
			["r"] = 0,
			["s"] = "金属和矿石",
			["seen"] = 1798357396,
			["t"] = "商品",
		},
		[4245] = {
			["b"] = 0,
			["e"] = "INVTYPE_BAG",
			["k"] = 1,
			["l"] = 25,
			["n"] = "小号丝质背包",
			["p"] = 500,
			["q"] = 1,
			["r"] = 0,
			["s"] = "背包",
			["seen"] = 1798357393,
			["t"] = "容器",
		},
		[5240] = {
			["b"] = 2,
			["e"] = "INVTYPE_RANGEDRIGHT",
			["k"] = 1,
			["l"] = 23,
			["n"] = "火焰魔杖",
			["p"] = 900,
			["q"] = 2,
			["r"] = 18,
			["s"] = "魔杖",
			["seen"] = 1798357528,
			["t"] = "武器",
		},
		[6948] = {
			["b"] = 1,
			["k"] = 1,
			["l"] = 1,
			["n"] = "炉石",
			["p"] = 0,
			["q"] = 1,
			["r"] = 0,
			["s"] = "垃圾",
			["seen"] = 1798357528,
			["t"] = "杂项",
		},
		[7076] = {
			["b"] = 0,
			["k"] = 10,
			["l"] = 55,
			["n"] = "大地精华",
			["p"] = 1000,
			["q"] = 2,
			["r"] = 0,
			["s"] = "元素",
			["seen"] = 1798357398,
			["t"] = "商品",
		},
		[15942] = {
			["b"] = 2,
			["e"] = "INVTYPE_WEAPONMAINHAND",
			["k"] = 1,
			["l"] = 30,
			["n"] = "魔法之锤",
			["p"] = 3000,
			["q"] = 2,
			["r"] = 25,
			["s"] = "单手锤",
			["seen"] = 1798357528,
			["t"] = "武器",
		},
		[16690] = {
			["b"] = 1,
			["e"] = "INVTYPE_ROBE",
			["k"] = 1,
			["l"] = 63,
			["n"] = "虔诚长袍",
			["p"] = 8000,
			["q"] = 3,
			["r"] = 58,
			["s"] = "布甲",
			["seen"] = 1798357528,
			["t"] = "护甲",
		},
		[16692] = {
			["b"] = 1,
			["e"] = "INVTYPE_HAND",
			["k"] = 1,
			["l"] = 52,
			["n"] = "虔诚手套",
			["p"] = 4000,
			["q"] = 3,
			["r"] = 47,
			["s"] = "布甲",
			["seen"] = 1798357528,
			["t"] = "护甲",
		},
		[16693] = {
			["b"] = 1,
			["e"] = "INVTYPE_HEAD",
			["k"] = 1,
			["l"] = 59,
			["n"] = "虔诚之冠",
			["p"] = 6000,
			["q"] = 3,
			["r"] = 54,
			["s"] = "布甲",
			["seen"] = 1798357528,
			["t"] = "护甲",
		},
	},
	["schema"] = 1,
	["settings"] = {
		["debug"] = false,
		["live"] = true,
		["macroBodies"] = false,
		["pad"] = 1,
	},
	["spells"] = {
		[2479] = {
			["n"] = "荣誉点数",
			["seen"] = 1798357528,
		},
		[3275] = {
			["n"] = "亚麻绷带",
			["seen"] = 1798357409,
		},
		[3276] = {
			["n"] = "厚亚麻绷带",
			["seen"] = 1798357409,
		},
		[6603] = {
			["n"] = "攻击",
			["seen"] = 1798357528,
		},
		[6788] = {
			["n"] = "虚弱灵魂",
			["seen"] = 1798357527,
		},
		[10101] = {
			["n"] = "法术10101",
			["seen"] = 1798357528,
		},
		[10102] = {
			["n"] = "法术10102",
			["seen"] = 1798357528,
		},
		[10103] = {
			["n"] = "法术10103",
			["seen"] = 1798357528,
		},
		[10104] = {
			["n"] = "法术10104",
			["seen"] = 1798357528,
		},
		[10105] = {
			["n"] = "法术10105",
			["seen"] = 1798357528,
		},
		[10106] = {
			["n"] = "法术10106",
			["seen"] = 1798357528,
		},
		[10107] = {
			["n"] = "法术10107",
			["seen"] = 1798357528,
		},
		[10108] = {
			["n"] = "法术10108",
			["seen"] = 1798357528,
		},
		[10109] = {
			["n"] = "法术10109",
			["seen"] = 1798357528,
		},
		[10894] = {
			["n"] = "暗言术：痛",
			["r"] = "等级 8",
			["seen"] = 1798357528,
		},
		[10938] = {
			["n"] = "真言术：韧",
			["r"] = "等级 6",
			["seen"] = 1798357527,
		},
		[15473] = {
			["n"] = "暗影形态",
			["seen"] = 1798357528,
		},
		[21101] = {
			["n"] = "法术21101",
			["seen"] = 1798357528,
		},
		[21102] = {
			["n"] = "法术21102",
			["seen"] = 1798357528,
		},
		[21111] = {
			["n"] = "法术21111",
			["seen"] = 1798357528,
		},
		[21121] = {
			["n"] = "法术21121",
			["seen"] = 1798357528,
		},
		[21122] = {
			["n"] = "法术21122",
			["seen"] = 1798357528,
		},
		[23028] = {
			["n"] = "奇特的术法",
			["seen"] = 1798357527,
		},
	},
}
