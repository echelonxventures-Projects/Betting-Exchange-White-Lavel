import React, { useEffect, useState } from "react";
import { View, Text, FlatList, StyleSheet, RefreshControl } from "react-native";
import { getWallet, Wallet } from "../api";

export default function WalletScreen() {
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  async function load() {
    try {
      const res = await getWallet();
      setWallets(res.wallets ?? []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
  }, []);

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Wallet</Text>
      <FlatList
        data={wallets}
        keyExtractor={(w) => w.id}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}
        ListEmptyComponent={<Text style={styles.empty}>No wallets yet</Text>}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <Text style={styles.currency}>{item.currency}</Text>
            <Text style={styles.balance}>{(Number(item.balance) / 100).toFixed(2)}</Text>
            <Text style={styles.locked}>Locked: {(Number(item.lockedBalance) / 100).toFixed(2)}</Text>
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
  currency: { fontSize: 14, color: "#666" },
  balance: { fontSize: 28, fontWeight: "bold", marginVertical: 4 },
  locked: { fontSize: 13, color: "#999" },
  empty: { textAlign: "center", color: "#999", marginTop: 40 },
});