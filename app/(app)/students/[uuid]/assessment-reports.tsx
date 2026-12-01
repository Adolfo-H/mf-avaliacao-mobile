"use no memo";
import { useMFTheme } from '@/contexts/MFThemeContext';
import { MFStyleSheet as StyleSheet, mfLegacyColor } from '@/lib/mf-styles';
import { Ionicons } from '@expo/vector-icons';
import type { File } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { downloadAssessmentReport } from '@/services/assessment-reports';
import { listStudentAssessmentHistory } from '@/services/assessment-history';
import type { StudentAssessmentHistoryEntry } from '@/types/assessment-history';

function dateBR(value: string | null): string {
  if (!value) return 'Data indisponível';
  const [year, month, day] = value.split('-');
  return year && month && day ? `${day}/${month}/${year}` : value;
}

const PAGE_SIZE = 20;

export default function AssessmentReportsScreen() {
  void useMFTheme(); // Re-renderizar na troca de tema e largura.

  const params = useLocalSearchParams<{ uuid?: string | string[] }>();
  const studentUuid = Array.isArray(params.uuid) ? params.uuid[0] : params.uuid;

  const [items, setItems] = useState<StudentAssessmentHistoryEntry[]>([]);
  const [selectedUuid, setSelectedUuid] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [lastPage, setLastPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [report, setReport] = useState<{ file: File; uuid: string } | null>(null);
  const [profile, setProfile] = useState<'student' | 'complete'>('student');
  // O profissional escolhe explicitamente exportar fotos para o destinatário autorizado.
  const [includePhotos, setIncludePhotos] = useState(false);
  const reportFile = useRef<File | null>(null);
  const reportRequest = useRef(0);
  const discardReport = useCallback(() => {
    reportRequest.current += 1;
    const file = reportFile.current;
    reportFile.current = null;
    try { if (file?.exists) file.delete(); } catch { /* cópia pode já ter sido removida */ }
    setReport(null);
  }, []);
  const [error, setError] = useState('');
  const requestId = useRef(0);

  const load = useCallback(async (nextPage = 1, append = false, refresh = false) => {
    const id = ++requestId.current;
    if (!studentUuid) {
      setError('Aluno não identificado.');
      setLoading(false);
      return;
    }
    try {
      if (append) setLoadingMore(true);
      else if (refresh) setRefreshing(true);
      else setLoading(true);
      setError('');
      const result = await listStudentAssessmentHistory(studentUuid, {
        status: 'completed',
        per_page: PAGE_SIZE,
        page: nextPage,
      });
      if (id !== requestId.current) return;
      setItems(current => {
        if (!append) return result.data;
        const known = new Set(current.map(item => item.uuid));
        return [...current, ...result.data.filter(item => !known.has(item.uuid))];
      });
      setPage(result.meta.current_page);
      setLastPage(result.meta.last_page);
    } catch (exception) {
      if (id !== requestId.current) return;
      setError(exception instanceof Error ? exception.message : 'Falha ao carregar avaliações.');
    } finally {
      if (id === requestId.current) {
        setLoading(false);
        setLoadingMore(false);
        setRefreshing(false);
      }
    }
  }, [studentUuid]);

  useFocusEffect(useCallback(() => {
    void load(1);
    return () => {
      requestId.current += 1;
      discardReport();
      setDownloading(false);
      setIncludePhotos(false);
    };
  }, [load, discardReport]));

  async function openReport() {
    if (!studentUuid || !selectedUuid || downloading) return;
    discardReport();
    const generation = reportRequest.current;
    setDownloading(true);
    setError('');
    try {
      const file = await downloadAssessmentReport(studentUuid, selectedUuid, { profile, includePhotos });
      if (generation !== reportRequest.current) {
        if (file.exists) file.delete();
        return;
      }
      reportFile.current = file;
      setReport({ file, uuid: selectedUuid });
      // MF_PWA_REPORT_V1: no Safari o usuário abre a visualização com um segundo toque.
      if (Platform.OS !== 'web') {
        await file.preview({ title: 'Relatório de avaliação física', mimeType: 'application/pdf' });
      }
    } catch (exception) {
      if (generation === reportRequest.current) setError(exception instanceof Error ? exception.message : 'Falha ao abrir o PDF.');
    } finally {
      if (generation === reportRequest.current) setDownloading(false);
    }
  }

  async function shareReport() {
    if (!report || report.uuid !== selectedUuid || downloading) return;
    try {
      if (Platform.OS === 'web') {
        window.open(report.file.uri, '_blank', 'noopener,noreferrer');
        return;
      }
      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert('Compartilhamento indisponível', 'Este dispositivo não permite compartilhar arquivos neste momento.');
        return;
      }
      await Sharing.shareAsync(report.file.uri, {
        dialogTitle: 'Compartilhar relatório de avaliação física',
        mimeType: 'application/pdf',
        UTI: 'com.adobe.pdf',
      });
    } catch (exception) {
      setError(exception instanceof Error ? exception.message : 'Não foi possível compartilhar o PDF.');
    }
  }

  function clearTemporaryPdf() {
    discardReport();
    if (Platform.OS !== 'web') {
      Alert.alert('Arquivo temporário', 'A cópia local do PDF foi excluída do cache do aplicativo.');
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void load(1, false, true)} />
        }
      >
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} style={styles.back} accessibilityLabel="Voltar">
            <Ionicons name="chevron-back" color={mfLegacyColor('#123C47')} size={24} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={styles.eyebrow}>MF SAÚDE E MOVIMENTO</Text>
            <Text style={styles.title}>Relatórios PDF</Text>
          </View>
        </View>

        <Text style={styles.description}>
          Escolha uma avaliação concluída para gerar um relatório com as medidas e o acompanhamento disponível.
        </Text>

        <View style={styles.notice}>
          <Ionicons name="lock-closed-outline" color={mfLegacyColor('#40856C')} size={19} />
          <Text style={styles.noticeText}>
            Documento confidencial. Escolha o modelo e, se houver autorização vigente, inclua fotos de evolução. Não inclui laudos nem classificações não homologadas.
          </Text>
        </View>

        {error ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
            <Pressable onPress={() => void load(1)}>
              <Text style={styles.retry}>Tentar novamente</Text>
            </Pressable>
          </View>
        ) : null}

        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator color={mfLegacyColor('#40856C')} />
            <Text style={styles.muted}>Carregando avaliações concluídas...</Text>
          </View>
        ) : items.length === 0 && !error ? (
          <View style={styles.center}>
            <Ionicons name="document-text-outline" size={34} color={mfLegacyColor('#8A9998')} />
            <Text style={styles.emptyTitle}>Nenhuma avaliação concluída</Text>
            <Text style={styles.muted}>Finalize uma avaliação antes de gerar o relatório.</Text>
          </View>
        ) : (
          <>
            <Text style={styles.sectionTitle}>Selecione uma avaliação</Text>
            {items.map(item => {
              const selected = selectedUuid === item.uuid;
              return (
                <Pressable
                  key={item.uuid}
                  disabled={downloading}
                  style={[styles.item, selected && styles.itemSelected]}
                  onPress={() => { discardReport(); setIncludePhotos(false); setSelectedUuid(item.uuid); setError(''); }}
                >
                  <Ionicons
                    name={selected ? 'radio-button-on' : 'radio-button-off'}
                    size={22}
                    color={selected ? '#40856C' : '#90A3A1'}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemTitle}>{dateBR(item.evaluation_date)}</Text>
                    <Text style={styles.muted}>{item.evaluator?.name || 'Avaliador não informado'}</Text>
                    <Text style={styles.itemCaption}>
                      Peso: {item.weight_kg === null ? '—' : `${item.weight_kg} kg`} · IMC: {item.bmi ?? '—'}
                    </Text>
                  </View>
                  <Ionicons name="document-attach-outline" size={21} color={mfLegacyColor('#40856C')} />
                </Pressable>
              );
            })}
            {page < lastPage ? (
              <Pressable
                style={styles.loadMore}
                disabled={loadingMore}
                onPress={() => void load(page + 1, true)}
              >
                <Text style={styles.loadMoreText}>{loadingMore ? 'Carregando...' : 'Ver mais avaliações'}</Text>
              </Pressable>
            ) : null}
          </>
        )}

        <View style={{ marginTop: 20 }}>
          <Text style={styles.sectionTitle}>Modelo do relatório</Text>
          {(['student', 'complete'] as const).map(model => (
            <Pressable
              key={model}
              accessibilityRole="radio"
              accessibilityState={{ checked: profile === model, disabled: downloading }}
              disabled={downloading}
              style={[styles.item, profile === model && styles.itemSelected]}
              onPress={() => { discardReport(); setProfile(model); }}
            >
              <Ionicons name={profile === model ? 'radio-button-on' : 'radio-button-off'} size={22} color={mfLegacyColor('#40856C')} />
              <View style={{ flex: 1 }}>
                <Text style={styles.itemTitle}>{model === 'student' ? 'Relatório do aluno (padrão MF)' : 'Relatório completo'}</Text>
                <Text style={styles.muted}>{model === 'student' ? 'Composição corporal, perímetros, evolução das medidas e fotos opcionais.' : 'Inclui também anamnese resumida, postura e testes efetivamente registrados.'}</Text>
              </View>
            </Pressable>
          ))}
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: includePhotos, disabled: downloading || !selectedUuid }}
            disabled={downloading || !selectedUuid}
            style={[styles.item, includePhotos && styles.itemSelected]}
            onPress={() => { discardReport(); setIncludePhotos(value => !value); }}
          >
            <Ionicons name={includePhotos ? 'checkbox-outline' : 'square-outline'} size={23} color={mfLegacyColor('#40856C')} />
            <View style={{ flex: 1 }}>
              <Text style={styles.itemTitle}>Incluir fotos autorizadas no PDF</Text>
              <Text style={styles.muted}>Compara a avaliação anterior disponível com a atual, na mesma posição. Marque apenas se a entrega ao aluno ou responsável estiver autorizada. Para menores, confirme a autorização do responsável legal. A API exige consentimento fotográfico vigente e uso externo autorizado.</Text>
            </View>
          </Pressable>
        </View>
        <Pressable
          style={[styles.mainButton, (!selectedUuid || downloading) && styles.disabled]}
          disabled={!selectedUuid || downloading}
          onPress={() => void openReport()}
        >
          {downloading ? <ActivityIndicator color={mfLegacyColor('#FFFFFF')} /> : <Ionicons name="document-text-outline" color={mfLegacyColor('#FFFFFF')} size={20} />}
          <Text style={styles.mainButtonText}>{downloading ? 'Gerando PDF...' : Platform.OS === 'web' ? 'Gerar PDF' : 'Gerar e visualizar PDF'}</Text>
        </Pressable>

        {report && report.uuid === selectedUuid ? (
          <View style={styles.actions}>
            <Pressable style={styles.actionButton} onPress={() => void shareReport()}>
              <Ionicons name="share-outline" color={mfLegacyColor('#40856C')} size={19} />
              <Text style={styles.actionText}>{Platform.OS === 'web' ? 'Abrir PDF / imprimir / compartilhar' : 'Compartilhar ou imprimir'}</Text>
            </Pressable>
            <Pressable style={styles.deleteButton} onPress={clearTemporaryPdf}>
              <Ionicons name="trash-outline" color={mfLegacyColor('#9F5555')} size={18} />
              <Text style={styles.deleteText}>Excluir cópia temporária</Text>
            </Pressable>
          </View>
        ) : null}
        <Text style={styles.footer}>
          O PDF é gerado na API com autorização de acesso e guardado temporariamente no cache do dispositivo. Não compartilhe sem a finalidade e autorização adequadas.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F7F8F6' },
  container: { flex: 1 },
  content: { paddingHorizontal: 19, paddingTop: 17, paddingBottom: 60 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  back: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  eyebrow: { color: '#40856C', fontWeight: '800', fontSize: 10 },
  title: { fontSize: 21, color: '#123C47', fontWeight: '800', marginTop: 4 },
  description: { color: '#617779', fontSize: 12, lineHeight: 18, marginBottom: 16 },
  notice: { borderRadius: 15, backgroundColor: '#EAF3EF', padding: 14, flexDirection: 'row', gap: 10, marginBottom: 20 },
  noticeText: { flex: 1, fontSize: 11, color: '#315F52', lineHeight: 17 },
  errorBox: { borderRadius: 14, padding: 15, backgroundColor: '#FFF0EF', marginBottom: 16 },
  errorText: { color: '#A34949', fontSize: 12 },
  retry: { color: '#123C47', fontWeight: '800', fontSize: 12, marginTop: 8 },
  center: { alignItems: 'center', padding: 28, gap: 10 },
  emptyTitle: { color: '#123C47', fontWeight: '800', fontSize: 14 },
  muted: { color: '#809091', fontSize: 11, marginTop: 4 },
  sectionTitle: { color: '#123C47', fontSize: 13, fontWeight: '800', marginBottom: 12 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E1E9E5', padding: 15, borderRadius: 16, marginBottom: 9 },
  itemSelected: { borderColor: '#40856C', backgroundColor: '#F1F8F3' },
  itemTitle: { fontSize: 14, fontWeight: '800', color: '#123C47' },
  itemCaption: { color: '#647D7E', fontSize: 10, marginTop: 7 },
  loadMore: { alignItems: 'center', backgroundColor: '#FFFFFF', borderRadius: 12, padding: 14 },
  loadMoreText: { color: '#40856C', fontSize: 12, fontWeight: '800' },
  mainButton: { marginTop: 20, flexDirection: 'row', gap: 9, justifyContent: 'center', alignItems: 'center', backgroundColor: '#123C47', padding: 17, borderRadius: 15 },
  mainButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  disabled: { opacity: 0.45 },
  actions: { gap: 9, marginTop: 12 },
  actionButton: { flexDirection: 'row', gap: 9, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#40856C', padding: 14, borderRadius: 14 },
  actionText: { color: '#40856C', fontWeight: '800', fontSize: 12 },
  deleteButton: { flexDirection: 'row', gap: 9, alignItems: 'center', justifyContent: 'center', padding: 13 },
  deleteText: { color: '#9F5555', fontWeight: '700', fontSize: 12 },
  footer: { marginTop: 20, color: '#718487', textAlign: 'center', fontSize: 10, lineHeight: 16 },
});
