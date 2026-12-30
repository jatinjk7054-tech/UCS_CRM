import './routeSkeleton.css';

const Bar = ({ w, h = 12, style, className = '' }) => (
  <span
    className={`nga-rsk-bar ${className}`}
    style={{ width: w, height: h, borderRadius: style?.r ?? Math.min(8, h / 2), ...style }}
  />
);

const Card = ({ children, className = '', style }) => (
  <div className={`nga-rsk-card ${className}`} style={style}>{children}</div>
);

function variantFor(path) {
  const p = String(path || '');
  if (p.includes('/station-mgmt')) return 'stations';
  if (p.includes('/leads-hub')) return 'leads';
  if (p.includes('/my-tickets') || p.includes('/to-super-admin')) return 'tickets';
  if (p.endsWith('/chat')) return 'chat';
  if (p.includes('/whatsapp')) return 'chat';
  if (p.includes('/dashboard') || p === '/ngo-admin' || p === '/ngo-admin/') return 'dashboard';
  return 'generic';
}

function Row({ children, gap = 8, align = 'center', style }) {
  return (
    <div className="nga-rsk-row" style={{ gap, alignItems: align, ...style }}>{children}</div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="nga-rsk-page">
      <div className="nga-rsk-head">
        <div className="nga-rsk-stack" style={{ gap: 8 }}>
          <Bar w={140} h={26} style={{ r: 6 }} />
          <Bar w={300} h={11} />
        </div>
        <Bar w={110} h={36} style={{ r: 12 }} />
      </div>

      <Card className="nga-rsk-filter">
        <Row gap={8}>
          {[74, 84, 72, 72, 70].map((w, i) => <Bar key={i} w={w} h={26} style={{ r: 8 }} />)}
        </Row>
        <Row gap={8}>
          {[86, 60, 68, 62].map((w, i) => <Bar key={i} w={w} h={26} style={{ r: 8 }} />)}
          <Bar w={160} h={34} style={{ r: 10 }} />
        </Row>
      </Card>

      <div className="nga-rsk-grid" style={{ gridTemplateColumns: '5fr 7fr' }}>
        <div className="nga-rsk-stack" style={{ gap: 16 }}>
          <Card>
            <Row style={{ justifyContent: 'space-between' }}>
              <div className="nga-rsk-stack" style={{ gap: 6 }}>
                <Bar w={120} h={14} />
                <Bar w={180} h={10} />
              </div>
              <Bar w={96} h={24} style={{ r: 6 }} />
            </Row>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginTop: 12 }}>
              {[0, 1, 2].map((i) => (
                <Bar key={i} h={58} style={{ width: '100%', r: 12 }} />
              ))}
            </div>
            <Bar w={120} h={10} style={{ marginTop: 10 }} />
          </Card>
          <Card>
            <Row style={{ justifyContent: 'space-between' }}>
              <div className="nga-rsk-stack" style={{ gap: 6 }}>
                <Bar w={130} h={14} />
                <Bar w={160} h={10} />
              </div>
              <div className="nga-rsk-stack" style={{ gap: 5, alignItems: 'flex-end' }}>
                <Bar w={80} h={22} style={{ r: 6 }} />
                <Bar w={64} h={9} />
              </div>
            </Row>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginTop: 12 }}>
              {[0, 1, 2].map((i) => (
                <Bar key={i} h={66} style={{ width: '100%', r: 12 }} />
              ))}
            </div>
          </Card>
        </div>

        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <div className="nga-rsk-stack" style={{ gap: 6 }}>
              <Bar w={190} h={14} />
              <Bar w={220} h={10} />
            </div>
            <Row gap={8}>
              <Bar w={84} h={24} style={{ r: 6 }} />
              <Bar w={92} h={30} style={{ r: 8 }} />
            </Row>
          </Row>
          <div className="nga-rsk-stack" style={{ gap: 14, marginTop: 16 }}>
            {[68, 56, 44, 30, 48].map((w, i) => (
              <Row key={i} gap={12}>
                <Row gap={6} style={{ width: 106, flexShrink: 0 }}>
                  <Bar w={20} h={20} style={{ r: 999 }} />
                  <Bar w={52} h={18} style={{ r: 5 }} />
                </Row>
                <div style={{ flex: 1, height: 10, background: 'rgba(227, 232, 224, 0.55)', borderRadius: 999, overflow: 'hidden' }}>
                  <Bar w={`${w}%`} h={10} style={{ r: 999 }} />
                </div>
                <Bar w={38} h={16} style={{ r: 5 }} />
                <Bar w={44} h={16} style={{ r: 5 }} />
              </Row>
            ))}
          </div>
          <div className="nga-rsk-stack" style={{ gap: 7, marginTop: 18, paddingTop: 12, borderTop: '1px solid #edf1ea' }}>
            <Bar w="62%" h={10} />
            <Bar w="48%" h={10} />
            <Bar w="78%" h={10} />
            <Bar w="42%" h={10} />
          </div>
        </Card>
      </div>

      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Row gap={8}>
            <Bar w={170} h={14} />
            <Bar w={90} h={10} />
          </Row>
          <Row gap={14}>
            <Bar w={110} h={10} />
            <Bar w={110} h={10} />
            <Bar w={110} h={10} />
          </Row>
        </Row>
        <Bar h={10} style={{ width: '100%', marginTop: 12, r: 999 }} />
        <Row style={{ justifyContent: 'space-between', marginTop: 8 }}>
          <Bar w={70} h={9} />
          <Bar w={70} h={9} />
        </Row>
        <Row gap={18} style={{ marginTop: 10 }}>
          {[0, 1, 2, 3, 4].map((i) => <Bar key={i} w={98} h={10} />)}
        </Row>
      </Card>

      <div className="nga-rsk-grid" style={{ gridTemplateColumns: '6fr 6fr' }}>
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <Bar w={170} h={14} />
            <Row gap={6}><Bar w={96} h={18} style={{ r: 999 }} /><Bar w={62} h={16} /></Row>
          </Row>
          <Row gap={16} style={{ marginTop: 14 }}>
            <Bar w={76} h={76} style={{ r: 999 }} />
            <div className="nga-rsk-stack" style={{ gap: 7 }}>
              <Bar w={72} h={22} />
              <Bar w={160} h={10} />
            </div>
          </Row>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginTop: 14 }}>
            {[0, 1, 2].map((i) => <Bar key={i} h={50} style={{ width: '100%', r: 10 }} />)}
          </div>
        </Card>
        <Card>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
            {[0, 1].map((col) => (
              <div key={col} className="nga-rsk-stack" style={{ gap: 9 }}>
                <Bar w={94} h={10} style={{ marginBottom: 3 }} />
                {[0, 1, 2, 3].map((i) => <Bar key={i} h={36} style={{ width: '100%', r: 10 }} />)}
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '14px 16px', display: 'flex', justifyContent: 'space-between', gap: 12 }}>
          <Row gap={8}>
            <Bar w={170} h={14} />
            <Bar w={56} h={18} style={{ r: 999 }} />
            <Bar w={130} h={10} />
          </Row>
          <Bar w={150} h={32} style={{ r: 8 }} />
        </div>
        <div style={{ padding: '0 16px 10px', display: 'flex', gap: 8 }}>
          {[72, 76, 70, 82, 74].map((w, i) => <Bar key={i} w={w} h={22} style={{ r: 999 }} />)}
        </div>
        <div style={{ borderTop: '1px solid #edf1ea', padding: '10px 16px', display: 'grid', gridTemplateColumns: '1.4fr 1fr 1fr 1fr 1fr 1fr 1fr', gap: 12 }}>
          {[0, 1, 2, 3, 4, 5, 6].map((i) => <Bar key={i} h={9} style={{ width: i === 0 ? 110 : 54 }} />)}
        </div>
        {[0, 1, 2, 3, 4, 5].map((r) => (
          <div key={r} style={{ padding: '12px 16px', borderTop: '1px solid #f0f3ee', display: 'grid', gridTemplateColumns: '1.4fr 1fr 1fr 1fr 1fr 1fr 1fr', gap: 12, alignItems: 'center' }}>
            <Bar w={120} h={11} />
            {[0, 1, 2, 3, 4, 5].map((c) => <Bar key={c} w={42} h={10} />)}
          </div>
        ))}
      </Card>

      <div className="nga-rsk-grid" style={{ gridTemplateColumns: '6fr 6fr' }}>
        {[3, 4].map((count, idx) => (
          <Card key={idx}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Row gap={8}>
                <Bar w={18} h={18} style={{ r: 999 }} />
                <Bar w={140} h={14} />
                <Bar w={100} h={18} style={{ r: 999 }} />
              </Row>
              <Bar w={130} h={30} style={{ r: 8 }} />
            </Row>
            <div className="nga-rsk-stack" style={{ gap: 14, marginTop: 14 }}>
              {Array.from({ length: count }).map((_, i) => (
                <Row key={i} style={{ justifyContent: 'space-between' }}>
                  <Row gap={10}>
                    <Bar w={28} h={28} style={{ r: 999 }} />
                    <div className="nga-rsk-stack" style={{ gap: 5 }}>
                      <Bar w={132} h={12} />
                      <Bar w={168} h={9} />
                    </div>
                  </Row>
                  <Row gap={10}>
                    <Bar w={56} h={12} />
                    <Bar w={54} h={20} style={{ r: 999 }} />
                  </Row>
                </Row>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

function LeadsSkeleton() {
  return (
    <div className="nga-rsk-page">
      <div className="nga-rsk-head">
        <div className="nga-rsk-stack" style={{ gap: 7 }}>
          <Bar w={120} h={10} />
          <Bar w={180} h={26} style={{ r: 6 }} />
          <Bar w={320} h={11} />
        </div>
        <Row gap={8}>
          <Bar w={112} h={34} style={{ r: 10 }} />
          <Bar w={126} h={34} style={{ r: 10 }} />
          <Bar w={92} h={34} style={{ r: 10 }} />
        </Row>
      </div>
      <div className="nga-rsk-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
        {[0, 1, 2, 3].map((i) => (
          <Card key={i}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Bar w={42} h={42} style={{ r: 12 }} />
              <Bar w={38} h={10} />
            </Row>
            <Bar w={110} h={11} style={{ marginTop: 12 }} />
            <Bar w={64} h={22} style={{ marginTop: 8 }} />
            <Bar w={120} h={9} style={{ marginTop: 8 }} />
          </Card>
        ))}
      </div>
      <Card style={{ padding: 12 }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Row gap={8}>
            {[56, 64, 62, 58].map((w, i) => <Bar key={i} w={w} h={26} style={{ r: 999 }} />)}
          </Row>
          <Row gap={8}>
            <Bar w={220} h={32} style={{ r: 8 }} />
            <Bar w={88} h={32} style={{ r: 8 }} />
            <Bar w={100} h={32} style={{ r: 8 }} />
          </Row>
        </Row>
      </Card>
      <div className="nga-rsk-grid" style={{ gridTemplateColumns: '7fr 5fr' }}>
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ padding: '10px 16px', borderBottom: '1px solid #edf1ea', display: 'flex', justifyContent: 'space-between' }}>
            <Bar w={110} h={10} />
            <Bar w={90} h={10} />
          </div>
          <div className="nga-rsk-stack" style={{ gap: 0 }}>
            {Array.from({ length: 7 }).map((_, i) => (
              <div key={i} style={{ padding: '13px 16px', borderTop: i ? '1px solid #f0f3ee' : 'none', display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <div className="nga-rsk-stack" style={{ gap: 7, flex: 1 }}>
                  <Row gap={8}>
                    <Bar w={110} h={12} />
                    <Bar w={44} h={16} style={{ r: 5 }} />
                    <Bar w={74} h={10} />
                  </Row>
                  <Bar w="58%" h={10} />
                  <Bar w={130} h={9} />
                </div>
                <div className="nga-rsk-stack" style={{ gap: 6, alignItems: 'flex-end' }}>
                  <Bar w={70} h={20} style={{ r: 999 }} />
                  <Bar w={58} h={16} style={{ r: 999 }} />
                </div>
              </div>
            ))}
          </div>
        </Card>
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <div className="nga-rsk-stack" style={{ gap: 6 }}>
              <Bar w={130} h={14} />
              <Bar w={170} h={10} />
            </div>
            <Bar w={80} h={18} style={{ r: 999 }} />
          </Row>
          <Bar h={62} style={{ width: '100%', marginTop: 14, r: 12 }} />
          <div className="nga-rsk-stack" style={{ gap: 8, marginTop: 14 }}>
            {[100, 88, 92, 76, 84].map((w, i) => <Bar key={i} w={`${w}%`} h={10} />)}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 16 }}>
            {[0, 1, 2, 3].map((i) => <Bar key={i} h={42} style={{ width: '100%', r: 10 }} />)}
          </div>
          <Bar h={36} style={{ width: '100%', marginTop: 16, r: 10 }} />
        </Card>
      </div>
    </div>
  );
}

function TicketsSkeleton() {
  return (
    <div className="nga-rsk-page">
      <div className="nga-rsk-head">
        <div className="nga-rsk-stack" style={{ gap: 7 }}>
          <Bar w={104} h={10} />
          <Bar w={150} h={26} style={{ r: 6 }} />
          <Bar w={340} h={11} />
        </div>
        <Row gap={8}>
          <Bar w={36} h={36} style={{ r: 10 }} />
          <Bar w={128} h={36} style={{ r: 10 }} />
        </Row>
      </div>
      <div className="nga-rsk-grid" style={{ gridTemplateColumns: 'repeat(5, 1fr)' }}>
        {[0, 1, 2, 3, 4].map((i) => (
          <Card key={i}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Bar w={i === 0 ? 48 : 76} h={10} />
              <Bar w={17} h={17} style={{ r: 5 }} />
            </Row>
            <Bar w={36} h={18} style={{ marginTop: 10 }} />
          </Card>
        ))}
      </div>
      <Card style={{ padding: '10px 16px' }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Row gap={16}>
            {[56, 62, 86, 78, 62].map((w, i) => <Bar key={i} w={w} h={12} />)}
          </Row>
          <Bar w={210} h={32} style={{ r: 8 }} />
        </Row>
      </Card>
      <div className="nga-rsk-grid" style={{ gridTemplateColumns: '7fr 5fr' }}>
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ padding: '10px 16px', background: '#f8fafc', borderBottom: '1px solid #edf1ea', display: 'flex', justifyContent: 'space-between' }}>
            <Bar w={94} h={10} />
            <Bar w={122} h={10} />
          </div>
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} style={{ padding: '13px 16px', borderTop: i ? '1px solid #f0f3ee' : 'none', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div className="nga-rsk-stack" style={{ gap: 7, flex: 1 }}>
                <Row gap={8}>
                  <Bar w={i % 2 ? 88 : 112} h={13} />
                  <Bar w={30} h={10} />
                  <Bar w={68} h={16} style={{ r: 5 }} />
                </Row>
                <Bar w="44%" h={10} />
              </div>
              <Bar w={62} h={20} style={{ r: 999 }} />
            </div>
          ))}
        </Card>
        <Card>
          <Row style={{ justifyContent: 'space-between', paddingBottom: 12, borderBottom: '1px solid #edf1ea' }}>
            <div className="nga-rsk-stack" style={{ gap: 7 }}>
              <Bar w={150} h={10} />
              <Bar w={190} h={14} />
            </div>
            <Bar w={62} h={20} style={{ r: 999 }} />
          </Row>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 14 }}>
            {[0, 1].map((i) => <Bar key={i} h={48} style={{ width: '100%', r: 12 }} />)}
          </div>
          <Bar h={78} style={{ width: '100%', marginTop: 12, r: 12 }} />
          <Bar h={38} style={{ width: '100%', marginTop: 12, r: 12 }} />
          <div className="nga-rsk-stack" style={{ gap: 8, marginTop: 16 }}>
            <Bar w={96} h={10} />
            <Bar h={54} style={{ width: '100%', r: 10 }} />
            <Row gap={8}><Bar w="60%" h={34} style={{ r: 10 }} /><Bar w="38%" h={34} style={{ r: 10 }} /></Row>
          </div>
        </Card>
      </div>
    </div>
  );
}

function StationsSkeleton() {
  return (
    <div className="nga-rsk-page">
      <div className="nga-rsk-head">
        <Row gap={14} style={{ alignItems: 'center' }}>
          <Bar w={170} h={24} style={{ r: 6 }} />
          <Row gap={4}>
            {[54, 54, 62].map((w, i) => <Bar key={i} w={w} h={28} style={{ r: 8 }} />)}
          </Row>
        </Row>
        <Row gap={8}>
          <Bar w={220} h={34} style={{ r: 8 }} />
          <Bar w={34} h={34} style={{ r: 8 }} />
        </Row>
      </div>
      <div className="nga-rsk-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)', alignItems: 'start' }}>
        {['#2563eb', '#047857', '#be185d'].map((color, col) => (
          <Card key={col} style={{ padding: 0, overflow: 'hidden' }}>
            <div style={{ padding: '12px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #edf1ea' }}>
              <Bar w={62} h={14} style={{ background: color, opacity: 0.85 }} />
              <Bar w={96} h={10} />
            </div>
            <div style={{ padding: '8px 14px', display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f0f3ee' }}>
              <Bar w={52} h={9} />
              <Bar w={64} h={9} />
            </div>
            <div className="nga-rsk-stack" style={{ gap: 8, padding: 12 }}>
              {Array.from({ length: 8 }).map((_, i) => (
                <Row key={i} gap={8} style={{ alignItems: 'stretch' }}>
                  <Bar h={36} style={{ flex: 1, r: 8 }} />
                  <Bar h={30} style={{ flex: 1.15, r: 8 }} />
                </Row>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}

function ChatSkeleton() {
  return (
    <div className="nga-rsk-page">
      <div className="nga-rsk-head" style={{ alignItems: 'center' }}>
        <Bar w={104} h={24} style={{ r: 6 }} />
        <Row gap={8}>
          <Bar w={98} h={32} style={{ r: 8 }} />
          <Bar w={72} h={32} style={{ r: 8 }} />
        </Row>
      </div>
      <div className="nga-rsk-grid" style={{ gridTemplateColumns: '300px minmax(0, 1fr)', alignItems: 'stretch' }}>
        <Card style={{ padding: 0, overflow: 'hidden' }}>
          <div style={{ padding: 10, borderBottom: '1px solid #edf1ea', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <Bar h={32} style={{ width: '100%', r: 8 }} />
            <Row gap={6}>
              <Bar w={48} h={20} style={{ r: 6 }} />
              <Bar w={72} h={20} style={{ r: 6 }} />
              <Bar w={58} h={20} style={{ r: 6 }} />
            </Row>
          </div>
          <div style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <Bar w={66} h={9} style={{ margin: '4px 6px 0' }} />
            {[0, 1].map((i) => (
              <Row key={i} gap={9} style={{ padding: 7 }}>
                <Bar w={32} h={32} style={{ r: 8 }} />
                <div className="nga-rsk-stack" style={{ gap: 5, flex: 1 }}>
                  <Bar w="56%" h={11} />
                  <Bar w="84%" h={9} />
                  <Bar w="38%" h={8} />
                </div>
              </Row>
            ))}
            <Bar w={96} h={9} style={{ margin: '8px 6px 0' }} />
            <Row gap={9} style={{ padding: 7 }}>
              <Bar w={32} h={32} style={{ r: 8 }} />
              <div className="nga-rsk-stack" style={{ gap: 5, flex: 1 }}>
                <Bar w="48%" h={11} />
                <Bar w="70%" h={9} />
                <Bar w="42%" h={8} />
              </div>
            </Row>
          </div>
        </Card>
        <Card style={{ padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          <div style={{ padding: '12px 14px', borderBottom: '1px solid #edf1ea', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <Row gap={10}>
              <Bar w={34} h={34} style={{ r: 8 }} />
              <div className="nga-rsk-stack" style={{ gap: 5 }}>
                <Row gap={8}><Bar w={92} h={13} /><Bar w={86} h={14} style={{ r: 999 }} /></Row>
                <Bar w={156} h={9} />
              </div>
            </Row>
            <Row gap={6}><Bar w={30} h={30} style={{ r: 7 }} /><Bar w={30} h={30} style={{ r: 7 }} /></Row>
          </div>
          <div style={{ padding: '6px 14px', background: '#f8fafc', borderBottom: '1px solid #edf1ea', display: 'flex', justifyContent: 'space-between' }}>
            <Bar w="44%" h={9} />
            <Bar w={56} h={9} />
          </div>
          <div style={{ flex: 1, padding: 14, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <Row gap={8}><div style={{ flex: 1, height: 1, background: '#edf1ea' }} /><Bar w={72} h={14} style={{ r: 999 }} /><div style={{ flex: 1, height: 1, background: '#edf1ea' }} /></Row>
            {[0, 1].map((i) => (
              <Row key={i} gap={10} align="flex-start">
                <Bar w={30} h={30} style={{ r: 999 }} />
                <div className="nga-rsk-stack" style={{ gap: 6, flex: 1 }}>
                  <Row gap={6}><Bar w={94} h={11} /><Bar w={46} h={12} style={{ r: 4 }} /><Bar w={48} h={9} /></Row>
                  <Bar h={58} style={{ width: i === 0 ? '72%' : '58%', r: 12 }} />
                </div>
              </Row>
            ))}
            <Row gap={10} align="flex-start">
              <div style={{ width: 30 }} />
              <div className="nga-rsk-stack" style={{ gap: 6, flex: 1 }}>
                <Row gap={6}><Bar w={104} h={11} /><Bar w={52} h={12} style={{ r: 4 }} /></Row>
                <Bar h={42} style={{ width: '48%', r: 12 }} />
              </div>
            </Row>
          </div>
          <div style={{ padding: 10, borderTop: '1px solid #edf1ea', display: 'flex', gap: 6 }}>
            <Bar w={32} h={32} style={{ r: 8 }} />
            <Bar w={32} h={32} style={{ r: 8 }} />
            <Bar h={32} style={{ flex: 1, r: 8 }} />
            <Bar w={68} h={32} style={{ r: 8 }} />
          </div>
        </Card>
      </div>
    </div>
  );
}

function GenericSkeleton() {
  return (
    <div className="nga-rsk-page">
      <div className="nga-rsk-head">
        <div className="nga-rsk-stack" style={{ gap: 7 }}>
          <Bar w={150} h={24} style={{ r: 6 }} />
          <Bar w={280} h={11} />
        </div>
        <Bar w={104} h={34} style={{ r: 10 }} />
      </div>
      <div className="nga-rsk-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
        {[0, 1, 2].map((i) => (
          <Card key={i}>
            <Bar w={86} h={10} />
            <Bar w={74} h={22} style={{ marginTop: 10 }} />
            <Bar w={120} h={9} style={{ marginTop: 8 }} />
          </Card>
        ))}
      </div>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Bar w={150} h={13} />
          <Bar w={200} h={30} style={{ r: 8 }} />
        </Row>
        <div className="nga-rsk-stack" style={{ gap: 12, marginTop: 16 }}>
          {[100, 92, 96, 84, 90, 78].map((w, i) => <Bar key={i} w={`${w}%`} h={34} style={{ r: 8 }} />)}
        </div>
      </Card>
    </div>
  );
}

export default function RouteSkeleton({ path }) {
  const variant = variantFor(path);
  if (variant === 'stations') return <StationsSkeleton />;
  if (variant === 'leads') return <LeadsSkeleton />;
  if (variant === 'tickets') return <TicketsSkeleton />;
  if (variant === 'chat') return <ChatSkeleton />;
  if (variant === 'dashboard') return <DashboardSkeleton />;
  return <GenericSkeleton />;
}
