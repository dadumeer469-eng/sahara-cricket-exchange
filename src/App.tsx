import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './auth'
import { Layout } from './components/Layout'
import { Account } from './pages/Account'
import { Admin } from './pages/Admin'
import { Home } from './pages/Home'
import { InPlay } from './pages/InPlay'
import { Login } from './pages/Login'
import { Market } from './pages/Market'
import { Multi } from './pages/Multi'
import { ScrapedMarket } from './pages/ScrapedMarket'
import { Sports } from './pages/Sports'

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Layout>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/in-play" element={<InPlay />} />
            <Route path="/sports" element={<Sports />} />
            <Route path="/sports/market/:eventId" element={<Market />} />
            <Route path="/market/scraped/:matchKey" element={<ScrapedMarket />} />
            <Route path="/multi" element={<Multi />} />
            <Route path="/account" element={<Account />} />
            <Route path="/login" element={<Login />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="*" element={<Home />} />
          </Routes>
        </Layout>
      </AuthProvider>
    </BrowserRouter>
  )
}
