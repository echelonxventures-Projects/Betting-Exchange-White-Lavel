import React, { useState } from "react";
import { NavigationContainer } from "@react-navigation/native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { StatusBar } from "expo-status-bar";
import LoginScreen from "./src/screens/Login";
import WalletScreen from "./src/screens/Wallet";
import EventsScreen from "./src/screens/Events";
import CasinoScreen from "./src/screens/Casino";

const Tab = createBottomTabNavigator();

function Tabs() {
  return (
    <Tab.Navigator>
      <Tab.Screen name="Wallet" component={WalletScreen} />
      <Tab.Screen name="Events" component={EventsScreen} />
      <Tab.Screen name="Casino" component={CasinoScreen} />
    </Tab.Navigator>
  );
}

export default function App() {
  const [loggedIn, setLoggedIn] = useState(() => !!localStorage.getItem("betx_token"));

  if (!loggedIn) {
    return (
      <NavigationContainer>
        <LoginScreen navigation={{ replace: () => setLoggedIn(true) }} />
        <StatusBar style="auto" />
      </NavigationContainer>
    );
  }

  return (
    <NavigationContainer>
      <Tabs />
      <StatusBar style="auto" />
    </NavigationContainer>
  );
}