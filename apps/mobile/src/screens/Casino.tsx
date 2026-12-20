import React, { useEffect, useState } from "react";
import { View, Text, FlatList, StyleSheet, RefreshControl } from "react-native";
import api from "../api";

interface Game {
  id: string;
  name: string;
  provider: string;
  category: string;
  rtp: number;
  minBet: string;
  maxBet: string;
}

export default function CasinoScreen() {
  const [games, setGames] = useState<Game[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  async function load() {
    try {
      const res = await api.get("/casino/games");
      setGames(res.data.games ?? []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
  }, []);

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Casino</Text>
      <FlatList
        data={games}
        keyExtractor={(g) => g.id}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
        ListEmptyComponent={<Text style={styles.empty}>No games available</Text>}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <Text style={styles.name}>{item.name}</Text>
            <Text style={styles.meta}>{item.provider} · {item.category} · RTP {(item.rtp / 100).toFixed(1)}%</Text>
            <Text style={styles.bet}>Bet: {item.minBet} – {item.maxBet}</Text>
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 20, backgroundColor: "#f5f5f5" },
  title: { fontSize: 24, fontWeight: "bold", marginBottom: 20 },
  card: { backgroundColor: "#fff", borderRadius: 12, padding: 16, marginBottom: 12 },
  name: { fontSize: 16, fontWeight: "600" },
  meta: { fontSize: 13, color: "#666", marginTop: 4 },
  bet: { fontSize: 12, color: "#999", marginTop: 2 },
  empty: { textAlign: "center", color: "#999", marginTop: 40 },
});