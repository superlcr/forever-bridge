-- Minimal ForeverBridge SavedVariables following design.md 4.1 (hand-written fixture for fb-core tests).
ForeverBridgeDB = {
	["schema"] = 1,
	["addon"] = "1.0.0",
	["install"] = "a1b2c3d4e5f6",
	["settings"] = { ["live"] = false, ["pad"] = 25, ["debug"] = false, ["macroBodies"] = false },
	["items"] = {
		[2589] = { ["n"] = "亚麻布", ["q"] = 1, ["l"] = 5, ["t"] = "商品", ["s"] = "布料", ["p"] = 13, ["k"] = 20, ["seen"] = 1798300000 },
		[12359] = { ["n"] = "瑟银锭", ["q"] = 1, ["l"] = 50, ["p"] = 250, ["k"] = 20, ["seen"] = 1798300100 },
	},
	["spells"] = {
		[2259] = { ["n"] = "炼金术", ["r"] = "学徒" },
	},
	["chars"] = {
		["Player-6953-0000ABCD"] = {
			["meta"] = {
				["name"] = "Testchar", ["realm"] = "无尽之海", ["class"] = "MAGE", ["race"] = "Human", ["faction"] = "Alliance",
				["region"] = 5, ["portal"] = "CN", ["locale"] = "zhCN", ["level"] = 60,
				["firstSeen"] = 1798000000, ["lastSeen"] = 1798300000, ["lastLogout"] = 1798300000,
			},
			["seq"] = 4,
			["snap"] = {
				["player"] = { ["t"] = 1798300000, ["c"] = 1798299000, ["d"] = {
					["name"] = "Testchar", ["realm"] = "无尽之海", ["guid"] = "Player-6953-0000ABCD", ["class"] = "MAGE", ["className"] = "法师",
					["level"] = 60, ["money"] = 1234567, ["zone"] = "铁炉堡", ["faction"] = "Alliance",
				} },
				["bags"] = { ["t"] = 1798300000, ["c"] = 1798290000, ["d"] = {
					["money"] = 1234567,
					["bags"] = {
						{ ["bag"] = 0, ["size"] = 16, ["free"] = 14, ["items"] = {
							{ ["slot"] = 1, ["id"] = 2589, ["count"] = 20 },
							{ ["slot"] = 2, ["id"] = 12359, ["count"] = 4, ["s"] = "item:12359::::::::60" },
						} },
					},
				} },
				["prof.炼金术"] = { ["t"] = 1798200000, ["c"] = 1798200000, ["d"] = { ["name"] = "炼金术", ["rank"] = 300, ["max"] = 300, ["recipes"] = {} } },
			},
			["hist"] = {
				["money"] = { ["head"] = 3, ["n"] = 1500, ["rows"] = {
					{ ["seq"] = 1, ["t"] = 1798290000, ["delta"] = 500, ["total"] = 1234067, ["ctx"] = "loot", ["zone"] = "燃烧平原" },
					{ ["seq"] = 3, ["t"] = 1798290100, ["delta"] = 500, ["total"] = 1234567, ["ctx"] = "vendor" },
				} },
				["loot"] = { ["head"] = 2, ["n"] = 2000, ["rows"] = {
					{ ["seq"] = 2, ["t"] = 1798290050, ["id"] = 12359, ["count"] = 4, ["via"] = "self" },
				} },
				["session"] = { ["head"] = 2, ["n"] = 200, ["rows"] = {
					{ ["seq"] = 4, ["t"] = 1798300000, ["ev"] = "logout", ["money"] = 1234567, ["level"] = 60 },
				} },
			},
		},
	},
}
