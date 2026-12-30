import React from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import ParentDashboardScreen from "../pages/ParentDashboardScreen";
export function ParentRoutes(){return <Routes><Route path="/parent" element={<ParentDashboardScreen/>}/><Route path="*" element={<Navigate to="/parent" replace/>}/></Routes>;}
