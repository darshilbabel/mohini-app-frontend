import "../../style.css"
import "./shikshaChatStyle.css"
import { AiOutlineEye } from "react-icons/ai"
import { API_ENDPOINTS } from "../../constants/urls"
import { BiLoader } from "react-icons/bi"
import { clearFromStorage, handleS3Upload } from "../../services/storage_service"
import { createMessage } from "../interview-voice"
import { createUserProfileApi, getProfileUserApi } from "api/endpoints/user"
import { getChatsFromDB, endStoryV2Api, getStoryBySessionAPI, updateStoryMediaApi, updateReflectionStatusApi, getAI4BharatAudioApi, ai4BharatASRApi, getFlowInfoApi } from "../../api/endpoints"
import { postNonLlmChat } from "../../api/endpoints/chat_flow"
import { extractStoryData, extractTextBlocks, getEditorContentBlocks, handleMultipleUploads } from "../../utils/story"
import { FaCircle } from "react-icons/fa6"
import { FaMicrophone, FaRegStopCircle } from "react-icons/fa"
import { FiDownload } from "react-icons/fi"
import { FLOW_CONFIG } from "../../config/flowConfig"
import { getChatSessionApi, getCompanyBotApi } from "api/endpoints/chat"
import { getSessionDetails } from "../../services/api.service"
import { getStoryAllMedia, partialUpdateStoryById } from "api/endpoints/story"
import { getTranslatedIntroMessageApi } from "api/endpoints/ai"
import { GrGallery } from "react-icons/gr"
import { HiMiniSpeakerWave, HiMiniSpeakerXMark } from "react-icons/hi2"
import { LANGUAGE_ENUMS, languageList } from "./enum"
import { sessionFlowName, STATE_MACHINE_OPERATION_TYPE, FINISH_REASON_SOCKET, CONVERSATION_USER_TYPES } from "../../constants/session"
import { EDITOR_BLOCK_TYPE, EDITOR_CONFIG_TYPE } from "../../constants/editor"
import { MdAccountCircle, MdEdit, MdSend } from "react-icons/md"
import { RxCross2 } from "react-icons/rx"
import { setLanguage } from "../../i18n"
import { TbReload } from "react-icons/tb"
import { toast } from "react-toastify"
import { useAudio } from "hooks/useAudio"
import { useCallback, useEffect, useRef, useState, useMemo } from "react"
import { useChatDataSessionStore, useSiteDataSessionStore } from "store"
import { useChatStorage, useUserStorage, useSiteStorage } from "hooks/useStorage"
import { useChatWebhook } from "../../hooks/useChatWebhook"
import { useConfirmationPopup } from "hooks/useConfirmationPopup"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useNavigate, useSearchParams } from "react-router-dom"
import { useTranslation } from "react-i18next"
import Cookies from "universal-cookie"
import DOMPurify from "dompurify"
import EditorJS from "@editorjs/editorjs"
import env from "../../utils/env"
import Header from "@editorjs/header"
import List from "@editorjs/list"
import MainHeader from "./shikshaChatHeader"
import Notification, { showNotification } from "../../components/ToastMessage/TotastMessage"
import PdfDownloader from "../story/upload-content/pdfDownloader"
import PrivacyPolicyPopup from "../../components/TnC/privacyPolicyPopup"
import ReactMarkdown from "react-markdown"
import rehypeRaw from "rehype-raw"
import remarkGfm from "remark-gfm"
import ReportEditor from "components/ReportEditor"
import ReportEditorAuth from "../../components/ReportEditorAuth"
import ROUTES from "../../url"
import Swal from "sweetalert2"
import useCustomMediaQuery from "hooks/useCustomMediaQuery"
import useSmartChatStorage from "hooks/useSmartChatStorage"
import useUrlFlow from "../../hooks/useUrlFlow"
import useUserDataLocalStore from "store/slices/userData/userDataLocal"
import useVoiceRecord, { default_wave_surfer_config } from "../interview-text-voice/useVoiceRecord"
import WaveSurferPlayer from "../interview-text-voice/voice-player"
import { apiClient } from "../../api/client"
import CustomFormData from "../../components/Form/FormData"
import MultipleChoiceQuestions from "../../components/MultipleChoiceQuestions/MultipleChoiceQuestions"
import { isMCQEligible, extractMCQQuestionText } from "../../utils/mcqUtils"

const cookies = new Cookies()

async function fetchAudioUrlAsBase64(url) {
  const response = await fetch(url)
  const blob = await response.blob()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => resolve(reader.result.split(",")[1])
    reader.onerror = reject
    reader.readAsDataURL(blob)
  })
}

const DynamicVoiceChat = ({ type = "" }) => {
  const { flow: storageFlow } = useUrlFlow()
  const selectedChildFlowRoute = useChatStorage()(state => state.selectedChildFlowRoute)
  const activeFlowRoute = selectedChildFlowRoute || storageFlow
  const isYouthFlow = [sessionFlowName.Youth_21_25, sessionFlowName.Youth_12_20].includes(activeFlowRoute)
  const isEducationHouseConversationFlow = [sessionFlowName.Education_House_Conversation].includes(activeFlowRoute)

  // ========== useState Hooks ==========
  const [asrAudio, setAsrAudio] = useState([])
  const [audioCache, setAudioCache] = useState({})
  const [botNameToDisplay, setBotNameToDisplay] = useState("Bot")
  const [companySlug, setCompanySlug] = useState("")
  const [editor, setEditor] = useState(null)
  const [editorCopyChanges, setEditorCopyChanges] = useState(null)
  const [fileErrorText, setFileErrorText] = useState("")
  const [files, setFiles] = useState([])
  const [hasOverRideId, setHasOverRideId] = useState(null)
  const [hasStartedListening, setHasStartedListening] = useState(false)
  const [hasStartedRecording, setHasStartedRecording] = useState(false)
  const [intervalId, setIntervalId] = useState(null)
  const [isFetchingData, setIsFetchingData] = useState(false)
  const [isImageUploading, setIsImageUploading] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [isModalOpen, setIsModalOpen] = useState(false)
  const [isMute, setIsMute] = useState(true)
  const [isNextAllowed, setIsNextAllowed] = useState(true)
  const [isPdfDownloading, setIsPdfDownloading] = useState(false)
  const [isRecognizing, setIsRecognizing] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isStreamingComplete, setIsStreamingComplete] = useState(true)
  const [isTalking, setTalking] = useState(0)
  const [mediaRecorder, setMediaRecorder] = useState(null)
  const [noStoryFound, setNoStoryFound] = useState(false)
  const [reconText, setReconText] = useState("")
  const [seconds, setSeconds] = useState(0)
  const [sentences, setSentences] = useState([])
  const [shouldFetchIntro, setShouldFetchIntro] = useState(false)
  const [shouldSendMessage] = useState(true)
  const [ssoNavigationTriggered, setSsoNavigationTriggered] = useState(false)
  const [storyData, setStoryData] = useState(null)
  const [storyMediaIdArray] = useState(null)
  const [textMessage, setTextMessage] = useState("")
  const [trigger, setTrigger] = useState(false)
  const [triggerDownload, setTriggerDownload] = useState(false)
  const [stepMetadata, setStepMetadata] = useState([])
  const [activeOperationType, setActiveOperationType] = useState(null)
  const [activeValidations, setActiveValidations] = useState(null)
  const [activeBotMessage, setActiveBotMessage] = useState("")
  const [mcqSubmissionError, setMcqSubmissionError] = useState("")
  const isSubmittingMcqRef = useRef(false)

  // ========== useSelector Hooks ==========
  const [chatHistory, setChatHistory, removeChatHistory, getChatHistory] = useSmartChatStorage()
  const accessToken = useUserDataLocalStore(state => state.access_token)
  const acceptedTnc = useUserStorage()(state => state.has_accepted_tnc)
  const botName = useChatStorage()(state => state.botName)
  const chatLanguage = useSiteDataSessionStore(state => state.chatLanguage)
  const companyName = useUserStorage()(state => state.companyName)
  const firstName = useUserStorage()(state => state.firstName)
  const introMessage = useChatStorage()(state => state.introMessage)
  const isNewChatOpen = useChatStorage()(state => state.isNewChatOpen)
  const isOldChatOpen = useChatStorage()(state => state.isOldChatOpen)
  const languageToUse = useSiteDataSessionStore(state => state.chatLanguage)
  const preferredLanguage = useUserStorage()(state => state.preferredLanguage)
  const previousUrl = useSiteStorage()(state => state.previousUrl)
  const profileToUse = useUserStorage()(state => state.profileId)
  const projectIdStore = useChatStorage()(state => state.projectId)
  const sessionId = useChatStorage()(state => state.sessionId)
  const setChatLanguage = useSiteDataSessionStore(state => state.setChatLanguage)
  const setHasSelectedLanguage = useSiteDataSessionStore(state => state.setHasSelectedLanguage)
  const setLangProgress = useChatStorage()(state => state.setLangProgress)
  const setStorageFlow = useChatStorage()(state => state.setFlow)
  const setStrandStep = useChatDataSessionStore(state => state.setStrandStep)
  const showHomepage = useChatStorage()(state => state.showHomepage)
  const ssoRerouteURL = useSiteStorage()(state => state.ssoRerouteURL)
  const stateMachineLength = useChatStorage()(state => state.stateMachineLength)
  const strandStep = useChatDataSessionStore(state => state.strandStep)
  const didUserMute = useChatDataSessionStore(state => state.didUserMute)
  const setDidUserMute = useChatDataSessionStore(state => state.setDidUserMute)
  const taskId = useChatStorage()(state => state.taskId)
  const userState = useUserStorage()(state => state.state)
  const ipCity = useUserStorage()(state => state.ipCity)
  const ipState = useUserStorage()(state => state.ipState)
  const ipZipCode = useUserStorage()(state => state.ipZipCode)
  const ipFetched = useUserStorage()(state => state.ipFetched)

  // chat data actions
  const { setShowHomepage, setBotName, setChatbotClickedOn, setDefaultBotName, setIntroMessage, setIsChatVisible, setIsNewChatOpen, setIsOldChatOpen, setSelectedType, setSelectedChildFlowRoute, setSessionId, setStateMachineLength } = useChatStorage().getState()

  // user data actions
  const { setAcceptedTnC, setCompanyName, setFirstName, setState } = useUserStorage().getState()
  const { llmError, setLlmError } = useChatStorage().getState()
  const { setProfileId: setProfileToUse } = useUserStorage().getState()

  // ========== useRef Hooks ==========
  const textAreaRef = useRef(null)
  const lastBotMessageIndex = useRef(-1)
  const isInitialLoadRef = useRef(true)
  const endPageToScrollRef = useRef(null)
  const isIntroPlayed = useRef(false)

  // ========== react query hooks ==========
  const endStoryMutation = useMutation({ mutationFn: data => endStoryV2Api(data) })

  // ========= success callbacks ==========

  const redirectedRef = useRef(false)


  const {
    data: flowInfo,
    isError: isFlowInfoError,
    error: flowInfoError,
  } = useQuery({
    queryKey: [API_ENDPOINTS.FLOW_CONNECTION_INFO, storageFlow],
    queryFn: () => getFlowInfoApi(storageFlow),
    // staleTime: Infinity,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

  const { data: childFlowInfo } = useQuery({
    queryKey: [API_ENDPOINTS.FLOW_CONNECTION_INFO, selectedChildFlowRoute],
    queryFn: () => getFlowInfoApi(selectedChildFlowRoute),
    enabled: !!selectedChildFlowRoute,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

  const activeFlowInfo = childFlowInfo || flowInfo

  const {
    data: companyBotData,
    isError: isCompanyBotError,
  } = useQuery({
    queryKey: [API_ENDPOINTS.GET_COMPANY_BOT, companySlug, activeFlowInfo?.bot_route, languageToUse, accessToken],
    queryFn: () => getCompanyBotApi({ company_slug: companySlug, route: activeFlowInfo.bot_route, target_language: languageToUse }),
    enabled: !!(languageToUse && profileToUse && activeFlowInfo?.bot_route),
    refetchOnWindowFocus: false,
  })

  const { data: introMessageData, isLoading: isIntroMessageLoading } = useQuery({
    queryKey: [API_ENDPOINTS.BOT_VERNACULAR, activeFlowInfo?.bot_route, languageToUse],
    queryFn: () =>
      getTranslatedIntroMessageApi({
        language: languageToUse,
        company_bot__route: activeFlowInfo.bot_route,
      }),
    enabled: !!(companyBotData && languageToUse && companyBotData?.results?.length > 0 && activeFlowInfo?.bot_route),
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnMount: false,
  })

  const { data: chatSessionData } = useQuery({
    queryKey: [API_ENDPOINTS.GET_COMPANY_CHAT, sessionId],
    queryFn: () => getChatsFromDB(sessionId),
    enabled: !!sessionId,
    refetchOnWindowFocus: false,
  })

  const partialUpdateStoryByIdMutation = useMutation({ mutationFn: partialUpdateStoryById })

  // ========== Other Hooks ==========
  const [searchParams] = useSearchParams()
  const { t } = useTranslation()

  const { recordings, HiddenRecorder } = useVoiceRecord()

  const navigate = useNavigate()

  const { showGuestPopup, showConfirmationPopup } = useConfirmationPopup()
  const { stopAllAudio, audioRef } = useAudio()

  const onFinalReconnectAttempt = useCallback(() => {
    function onYesButtonClick() {
      try {
        let chat_history = getChatHistory()
        if (Array.isArray(chat_history)) {
          chat_history = chat_history.filter((chat, index) => !(index == chat_history.length - 1 && chat.source === "user"))
        }
        setChatHistory(chat_history)

        if (chat_history?.length === 1) {
          setShowHomepage(true)
        }

        window.location.reload()
      } catch (error) {
        console.error("Error cleaning chat history before reload:", error)
        window.location.reload()
      }
    }

    function onNoButtonClick() {
      if (accessToken) {
        clearFromStorage()
        navigate(-1)
      } else {
        resetChat()
      }
    }

    showConfirmationPopup(onYesButtonClick, onNoButtonClick)
  }, [])

  const onWebSocketClose = useCallback(event => {
    console.log("closed", event)
  }, [])

  const onWebSocketError = useCallback(error => {
    console.error("error", error)
  }, [])

  const onWebSocketOpen = useCallback(() => {
    const chat_history = getChatHistory()

    if (chat_history.filter(chat => chat.source === "user").length < 1) return
    if (!activeFlowInfo) return

    sendSocketMessage({
      type: "authenticate",
      sessionid: sessionId,
      profileid: profileToUse,
      projectid: projectIdStore || searchParams.get("projectId") || "",
      taskid: searchParams.get("taskId") || taskId,
      access_token: accessToken,
      route: chatLanguage,
      bot_route: activeFlowInfo.bot_route,
      flow_name: activeFlowRoute,
      address: {
        ipCity,
        ipState,
        ipZipCode,
      },
    })
  }, [sessionId, profileToUse, projectIdStore, searchParams, taskId, accessToken, chatLanguage, activeFlowRoute, ipFetched, activeFlowInfo])

  const onWebSocketMessage = useCallback(event => {
    // LLM websocket path active: ensure MCQ is not visible
    if (activeOperationType !== STATE_MACHINE_OPERATION_TYPE.LLM) {
      setActiveOperationType(STATE_MACHINE_OPERATION_TYPE.LLM)
      setActiveValidations(null)
      setActiveBotMessage("")
    }

    const data = JSON.parse(event.data)
    const message = data["text"]
    if (message.source === "bot") {
      setIsStreamingComplete(false)
      setSentences(prevSentences => {
        const updatedSentences = structuredClone(prevSentences)
        const lastSentence = updatedSentences[updatedSentences.length - 1]

        if (lastSentence?.source === "bot") {
          if (message?.msg) {
            lastSentence.message += message?.msg
          }
          if (message.finish_reason === FINISH_REASON_SOCKET && message?.audio_s3_url) {
            lastSentence.audio_s3_url = message.audio_s3_url
          }
        } else {
          updatedSentences.push({
            message: message?.msg || "",
            source: "bot",
            isNarrated: false,
            id: Date.now(),
            audio_s3_url: message.finish_reason === FINISH_REASON_SOCKET ? message?.audio_s3_url : undefined,
          })
          lastBotMessageIndex.current = updatedSentences.length - 1
        }
        return updatedSentences
      })
      handleScrollToView()
    } else {
      setIsStreamingComplete(true)
    }

    if (message.source === "user") {
      const chat_history = getChatHistory()
      const updated_chat_history = chat_history.map(chat => {
        if (!chat.received && chat.msg === message.msg) {
          return { ...chat, received: true }
        }
        return chat
      })
      setChatHistory(updated_chat_history)
    }

    if (message.finish_reason === FINISH_REASON_SOCKET && message.source === CONVERSATION_USER_TYPES.BOT) {
      setStrandStep(message?.step)
      handleScrollToView()
      setTalking(0)
      setIsStreamingComplete(true)
    }
  }, [])

  const isShikshalokamPublicType = true
  const shouldShowChatHistoryFeature = true

  const shouldShowMCQ = isMCQEligible({
    operation_type: activeOperationType,
    validations: activeValidations,
  })

  // ========== useMemo Hooks ==========

  const storyLoaderHeading = useMemo(() => {
    const heading_map = {
      [sessionFlowName.ListeningActivity]: "feedbackLoaderHeading",
      [sessionFlowName.GuestDiscussion]: "reportLoaderHeading",
      [sessionFlowName.LoginDiscussion]: "reportLoaderHeading",
      [sessionFlowName.SanjhiSikhiyaDiscussionBot]: "reportLoaderHeading",
      [sessionFlowName.Youth_21_25]: "youth_storyGuestLoaderHeading",
      [sessionFlowName.Youth_12_20]: "youth_storyGuestLoaderHeading",
      [sessionFlowName.Education_House_Conversation]: "education_house_conversation_storyGuestLoaderHeading",
      [sessionFlowName.LoginMiStory]: "storyLoaderHeading"
    }

    if (heading_map[activeFlowRoute]) return heading_map[activeFlowRoute]

    return "storyGuestLoaderHeading"
  }, [activeFlowRoute])

  const storyLoaderLabel = useMemo(() => {
    if ([sessionFlowName.GuestDiscussion, sessionFlowName.ListeningActivity, sessionFlowName.LoginDiscussion, sessionFlowName.SanjhiSikhiyaDiscussionBot].includes(activeFlowRoute)) {
      return "reportLoader"
    }
    else if([sessionFlowName.Youth_21_25, sessionFlowName.Youth_12_20].includes(activeFlowRoute)) {
      return "youth_storyLoader"
    }
    else if([sessionFlowName.Education_House_Conversation].includes(activeFlowRoute)) {
      return "education_house_conversation_storyLoader"
    }
    return "storyLoader"
  }, [activeFlowRoute])

  const projectId = useMemo(() => projectIdStore || searchParams.get("projectId"), [projectIdStore, searchParams])

  const tncText = useMemo(() => {
    let tncMap = {
      [sessionFlowName.StudyTeacherInterview]: "fgd_tncText",
      [sessionFlowName.StakeholderFGD]: "fgd_tncText",
      [sessionFlowName.BiharStudentFGD]: "fgd_tncText",
      [sessionFlowName.CommunityFGD]: "fgd_tncText",
    }
    if (tncMap[activeFlowRoute]) {
      return tncMap[activeFlowRoute]
    }
    return "tncText"
  }, [activeFlowRoute])

  const shouldFetchChatSession = useMemo(() => {
    return activeFlowRoute && [sessionFlowName.Reflection].includes(activeFlowRoute)
  }, [activeFlowRoute])

  const isInitialising = useMemo(() => {
    return !sessionId || chatHistory?.length === 0
  }, [sessionId, chatHistory])

  const webSocketUrl = useMemo(() => {
    return `${env.WS_PROTOCOL()}://${env.WEBSOCKET_HOST()}/${activeFlowInfo ? activeFlowInfo.websocket_url : ""}`
  }, [activeFlowInfo])

  const {
    sendMessage: sendSocketMessage,
    connect: connectToWebSocket,
    isConnected: isSocketConnected,
  } = useChatWebhook(webSocketUrl, {
    onOpen: onWebSocketOpen,
    onMessage: onWebSocketMessage,
    onClose: onWebSocketClose,
    onError: onWebSocketError,
    onFinalReconnectAttempt,
    autoConnect: false,
    reconnectAttempts: env.WEBSOCKET_RETRY_NUM(),
  })

  // ========================================================================
  // SECTION: Helper Functions (Must be defined before callbacks that use them)
  // These helper functions are used by callbacks and must be defined first
  // ========================================================================

  /**
   * Adds user messages to chat history
   * Creates and appends user message to conversation
   */
  const handleMessagesForUser = sentence => {
    const chat_history = [
      ...chatHistory,
      createMessage({
        msg: sentence,
        source: "user",
      }),
    ]
    setChatHistory(chat_history)

    return chat_history
  }

  async function partialMediaUpdate(updateId, include_in_story = false) {
    try {
      setIsLoading(true)
      const formData = {
        include_in_story: include_in_story,
        flow: activeFlowRoute,
        access_token: accessToken,
        session: sessionId,
      }
      await updateStoryMediaApi({ token: accessToken, data: formData, mediaId: updateId, partialUpdate: true })
    } catch (error) {
      console.error(error)
    } finally {
      setIsLoading(false)
    }
  }

  async function onEditorSave() {
    try {
      setIsLoading(true)
      setIsSaving(true)
      const outputData = await editor.save()
      const flow = activeFlowRoute

      let updatePayload = {
        id: storyData?.id,
        access_token: accessToken,
        session: sessionId,
        flow,
      }

      const blocks = outputData?.blocks || []
      const story_params = extractStoryData(activeFlowInfo?.editor_config, blocks)

      if (story_params) {
        updatePayload["other_params"] = {
          ...story_params,
        }

        if (storyData?.other_params) {
          updatePayload["other_params"] = {
            ...storyData?.other_params,
            ...story_params,
          }
        }
      } else {
        updatePayload["formatted_content"] = outputData?.blocks
      }

      const result = await partialUpdateStoryByIdMutation.mutateAsync({
        token: accessToken,
        data: updatePayload,
        storyId: updatePayload.id,
      })
      setStoryData(result)

      /**
       * * Navigation handled differently if authenticated user
       */
      if (accessToken) {
        await updateReflectionStatusApi(projectId, "completed", sessionFlowName.SsoFlow, accessToken)
        console.log("clearing storage")
        clearFromStorage()
        console.log("History length:", window.history.length)
        console.log("Can go back 1?", window.history.length > 1)
        console.log("Can go back 3?", window.history.length > 3)
        setSsoNavigationTriggered(true)
        const message = { type: "MItra", name: "MItra" }
        setTimeout(() => {
          window.postMessage(message, "*")
          console.log("Postmessage called")
        }, 500)

        console.log("navigating from the condtion to -3")
        navigate(-3, { replace: true })
      }
      setEditorCopyChanges(extractTextBlocks(result.formatted_content))
      setIsModalOpen(false)
    } catch (error) {
      console.error("Saving failed: ", error)
      if (accessToken) {
        clearFromStorage()
        navigate(-1)
      } else {
        window.location.reload()
      }
    } finally {
      setIsLoading(false)
      setIsSaving(false)
    }
  }

  /**
   * Stops audio playback and resets TTS state
   * Clears sentences queue and allows next audio to play
   */
  const handleOnStopSpeaking = async () => {
    try {
      try {
        if (audioRef.current) await audioRef.current.pause()
      } catch (error) {
        console.error({ error })
      }
      setHasOverRideId(null)
      setSentences([])
      setIsNextAllowed(true)
    } catch (error) {
      console.error({ error })
    }
  }

  /**
   * Transforms chat data from API into sentences and chat history format
   * @param {Object} chat - Chat object from API
   * @param {string} introMessage - The intro message to skip duplicates
   * @returns {Object|null} Transformed message object or null if should be skipped
   */
  const transformChatMessage = (chat, introMessage) => {
    // Skip intro message duplicates
    if (chat?.id === "intro_msg_id" || chat?.message === introMessage) {
      return null
    }

    // Use translated message if available
    const messageToUse = chat?.translated_message && chat?.translated_message !== "" ? chat?.translated_message : chat?.message

    const isBot = chat?.sender?.id === 1

    return {
      sentence: {
        message: isBot ? messageToUse : chat?.message,
        source: isBot ? "bot" : "user",
        isNarrated: true,
        id: chat?.id,
      },
      chatHistory: {
        msg: isBot ? messageToUse : chat?.message,
        source: isBot ? "bot" : "user",
        updated_at: chat?.id,
      },
    }
  }

  /**
   * Comparison functions for sorting by ID
   */
  function compareById(a, b) {
    return a.id - b.id
  }

  function compareByIdDesc(a, b) {
    return b.id - a.id
  }

  /**
   * Quick sort implementation for sorting arrays
   * @param {Array} arr - Array to sort
   * @param {Function} compare - Comparison function
   * @returns {Array} Sorted array
   */
  function quickSort(arr, compare) {
    if (arr?.length <= 1) {
      return arr
    }

    const pivot = arr[0]
    const left = []
    const right = []

    for (let i = 1; i < arr?.length; i++) {
      if (compare(arr[i], pivot) < 0) {
        left.push(arr[i])
      } else {
        right.push(arr[i])
      }
    }

    return [...quickSort(left, compare), pivot, ...quickSort(right, compare)]
  }

  const isNonLlmStep = step => stepMetadata.find(s => s.step === step)?.operation_type === STATE_MACHINE_OPERATION_TYPE.NON_LLM

  /**
   * Sends user message through WebSocket connection or HTTP for NON_LLM steps.
   * Handles message submission, WebSocket connection, and UI updates.
   */
  async function handleSendMessage(event) {
    if (event) {
      event.preventDefault()
      event.stopPropagation()
    }

    if (isSubmittingMcqRef.current || isFetchingData) return

    setLlmError("")
    handleOnStopSpeaking()
    setIsChatVisible(true)
    setShowHomepage(false)
    setIsMute(true)
    if (audioRef.current) {
      audioRef.current.pause()
      audioRef.current.currentTime = 0
    }

    if (!textMessage.trim()) return

    const chat_history = handleMessagesForUser(textMessage)

    // NON_LLM HTTP path: skip WebSocket for data-collection steps
    if (isNonLlmStep(strandStep || 1)) {
      setIsFetchingData(true)
      try {
        const res = await postNonLlmChat({
          session: sessionId,
          profile_id: profileToUse,
          message: textMessage,
          language: chatLanguage,
          flow_name: activeFlowRoute,
          company_bot: companyBotData?.results?.[0]?.id || 71,
          asr_audio: asrAudio && asrAudio.length > 0 ? asrAudio.join(',') : null
        })

        setAsrAudio([])

        const chat_history_after_send = getChatHistory()
        const updated_chat_history_after_send = chat_history_after_send.map(chat => {
          if (!chat.received && chat.msg === textMessage) {
            return { ...chat, received: true }
          }
          return chat
        })
        setChatHistory(updated_chat_history_after_send)

        const botMsg = res?.translated_bot_message || res?.bot_message
        if (botMsg) {
          console.log({ message: botMsg, source: "bot", isNarrated: false, id: Date.now(), audio_s3_url: res?.audio_s3_url })
          setSentences(prev => [...prev, { message: botMsg, source: "bot", isNarrated: false, id: Date.now(), audio_s3_url: res?.audio_s3_url }])
          handleMessagesForBot(botMsg, res?.audio_s3_url)
        }

        if (res?.step !== undefined) {
          setStrandStep(res.step)
        }

        if (isMCQEligible(res)) {
          setActiveOperationType(STATE_MACHINE_OPERATION_TYPE.NON_LLM)
          setActiveValidations(res.validations)
          setActiveBotMessage(extractMCQQuestionText(res))
        } else {
          setActiveOperationType(res?.operation_type || null)
          setActiveValidations(null)
          setActiveBotMessage("")
        }

        if (res?.is_complete) {
          setStrandStep(stateMachineLength)
          setIsStreamingComplete(true)
        }
        if (res?.operation_type === STATE_MACHINE_OPERATION_TYPE.LLM) {
          // Next step is LLM — open WebSocket to continue
          connectToWebSocket()
          sendSocketMessage({
            type: "authenticate",
            sessionid: sessionId,
            profileid: profileToUse,
            projectid: projectIdStore || searchParams.get("projectId") || "",
            taskid: searchParams.get("taskId") || taskId,
            access_token: accessToken,
            route: chatLanguage,
            bot_route: activeFlowInfo.bot_route,
            flow_name: activeFlowRoute,
            address: { ipCity, ipState, ipZipCode },
          })
        } else if (res?.operation_type === null) {
          console.log("Hello World")
        }
      } catch (err) {
        console.error("NON_LLM HTTP send failed:", err)
        setLlmError("Failed to send message. Please try again.")
      } finally {
        setIsFetchingData(false)
      }

      setAsrAudio([])
      handleScrollToView()
      setTextMessage("")
      return
    }

    // LLM WebSocket path (existing behaviour)
    if (chat_history.filter(chat => chat.source === "user").length === 1 || !isSocketConnected) {
      connectToWebSocket()
      sendSocketMessage({
        type: "authenticate",
        sessionid: sessionId,
        profileid: profileToUse,
        projectid: projectIdStore || searchParams.get("projectId") || "",
        taskid: searchParams.get("taskId") || taskId,
        access_token: accessToken,
        route: chatLanguage,
        bot_route: activeFlowInfo.bot_route,
        flow_name: activeFlowRoute,
        address: {
          ipCity,
          ipState,
          ipZipCode,
        },
      })
    }
    sendSocketMessage({
      text: textMessage,
      context: "",
      asr_audio: asrAudio && asrAudio.length > 0 ? asrAudio.join(',') : null,
    })

    setAsrAudio([])
    handleScrollToView()
    setTextMessage("")
  }

  // ========================================================================
  // SECTION: Message & Chat Handling Callbacks
  // These callbacks manage sending messages and fetching chat history
  // ========================================================================

  /**
   * Fetches company chat history for the current session
   * Transforms and batches chat messages to avoid duplicates
   */
  const handleCompanyChatCall = useCallback(async () => {
    try {
      const storedChatHistory = chatHistory
      if (storedChatHistory.length >= 1) {
        return
      }

      try {
        const sortedResult = quickSort(Array.isArray(chatSessionData?.results) ? chatSessionData.results : [], compareById)
        const intro_message = introMessage

        // Collect all new sentences and chat history items
        const newSentences = []
        const newChatHistoryItems = []

        // Use Set with IDs for reliable duplicate detection
        const existingChatIds = new Set(chatHistory.map(msg => msg.updated_at))

        // Add intro message if it exists and not already in history
        if (intro_message && !existingChatIds.has("intro_msg_id")) {
          newSentences.push({
            message: intro_message,
            source: "bot",
            isNarrated: true,
            id: "intro_msg_id",
          })

          newChatHistoryItems.push({
            msg: intro_message,
            source: "bot",
            updated_at: "intro_msg_id",
            received: true,
          })
        }

        // Process all chat messages
        sortedResult.forEach(chat => {
          const transformed = transformChatMessage(chat, intro_message)
          if (!transformed) {
            return // Skip duplicates
          }

          // Only add if not already in chat history
          if (!existingChatIds.has(transformed.chatHistory.updated_at)) {
            newSentences.push(transformed.sentence)
            newChatHistoryItems.push(transformed.chatHistory)
          }
        })

        // Batch state updates - update all at once
        if (newSentences.length > 0) {
          setSentences(prev => [...prev, ...newSentences])
        }

        if (newChatHistoryItems.length > 0) {
          console.log("filteredItems: ", newChatHistoryItems)
          setChatHistory([...chatHistory, ...newChatHistoryItems])
          lastBotMessageIndex.current += newChatHistoryItems.length
        }
      } catch (error) {
        console.error("Error fetching company chat data:", error)
      } finally {
        // setIsFetchingOldIntro(false)
        if (accessToken) {
          setIsLoading(false)
        }
      }
    } catch (error) {
      console.error("Error fetching company chat data:", error)
    } finally {
      // setIsFetchingOldIntro(false)
      if (accessToken) {
        setIsLoading(false)
      }
    }
  }, [introMessage, sessionId, chatSessionData])

  /**
   * Handles chat session button clicks from sidebar
   * Loads selected chat session or fetches intro for new session
   */
  const handleChatSessionButtonClick = useCallback(async () => {
    if (!activeFlowInfo) return
    lastBotMessageIndex.current = -1
    try {
      await handleCompanyChatCall()
    } catch (error) {
      console.error(error)
      // setIsIntroLoading(false)
    }
  }, [sessionId, activeFlowInfo, introMessage, handleCompanyChatCall])

  /**
   * Adds bot messages to chat history during streaming
   * Prevents duplicate messages and manages message state
   */
  const handleMessagesForBot = useCallback((sentence, audio_s3_url) => {
    if (isRecognizing || hasStartedListening || !shouldSendMessage) return

    const chat_history = structuredClone(getChatHistory())
    const lastMessage = chat_history[chat_history?.length - 1]
    if (lastMessage?.msg === sentence && lastMessage?.source === "bot") {
      return
    }

    if (lastMessage?.source === "bot") {
      lastMessage.msg += " " + sentence
      if (audio_s3_url) lastMessage.audio_s3_url = audio_s3_url
      setChatHistory([...chat_history])
    } else {
      setChatHistory([
        ...chat_history,
        {
          ...createMessage({
            msg: sentence,
            source: "bot",
            received: true,
          }),
          audio_s3_url,
        },
      ])
    }
  }, [])

  // Clear MCQ state when switching flows or child flows
  useEffect(() => {
    setActiveOperationType(null)
    setActiveValidations(null)
    setActiveBotMessage("")
    setMcqSubmissionError("")
  }, [activeFlowRoute, selectedChildFlowRoute])

  const handleMcqSubmit = useCallback(
    async (selectedChoices, messageText) => {
      if (!messageText || isSubmittingMcqRef.current || isFetchingData) return

      // Validate selection constraints against activeValidations config
      const minChoices = activeValidations?.config?.min_choices ?? 1
      const maxChoices = activeValidations?.config?.max_choices ?? 1
      const count = Array.isArray(selectedChoices) ? selectedChoices.length : 1
      if (count < minChoices || count > maxChoices) {
        return
      }

      isSubmittingMcqRef.current = true
      setIsFetchingData(true)
      setMcqSubmissionError("")
      handleOnStopSpeaking()
      setIsChatVisible(true)
      setShowHomepage(false)
      setIsMute(true)
      if (audioRef.current) {
        audioRef.current.pause()
        audioRef.current.currentTime = 0
      }

      // Display the selected answer label in chat history (unreceived until success)
      handleMessagesForUser(messageText)

      // Extract the choice key(s) to submit to backend API contract
      const submissionValue = Array.isArray(selectedChoices)
        ? selectedChoices.map(c => c.key || c).join(", ")
        : (selectedChoices?.key || messageText)

      try {
        const res = await postNonLlmChat({
          session: sessionId,
          profile_id: profileToUse,
          message: submissionValue,
          language: chatLanguage,
          flow_name: activeFlowRoute,
          company_bot: companyBotData?.results?.[0]?.id || 71,
          asr_audio: null,
        })

        // On success: mark user message as received
        const chat_history_after_send = getChatHistory()
        const updated_chat_history_after_send = chat_history_after_send.map(chat => {
          if (!chat.received && chat.msg === messageText) {
            return { ...chat, received: true }
          }
          return chat
        })
        setChatHistory(updated_chat_history_after_send)

        const botMsg = res?.translated_bot_message || res?.bot_message
        if (botMsg) {
          setSentences(prev => [...prev, { message: botMsg, source: "bot", isNarrated: false, id: Date.now(), audio_s3_url: res?.audio_s3_url }])
          handleMessagesForBot(botMsg, res?.audio_s3_url)
        }

        if (res?.step !== undefined) {
          setStrandStep(res.step)
        }

        // Apply exact visibility condition to subsequent response
        if (isMCQEligible(res)) {
          setActiveOperationType(STATE_MACHINE_OPERATION_TYPE.NON_LLM)
          setActiveValidations(res.validations)
          setActiveBotMessage(extractMCQQuestionText(res))
        } else {
          setActiveOperationType(res?.operation_type || null)
          setActiveValidations(null)
          setActiveBotMessage("")
        }

        setMcqSubmissionError("")

        if (res?.is_complete) {
          setStrandStep(stateMachineLength)
          setIsStreamingComplete(true)
        }

        if (res?.operation_type === STATE_MACHINE_OPERATION_TYPE.LLM) {
          // Next step is LLM — open WebSocket to continue
          connectToWebSocket()
          sendSocketMessage({
            type: "authenticate",
            sessionid: sessionId,
            profileid: profileToUse,
            projectid: projectIdStore || searchParams.get("projectId") || "",
            taskid: searchParams.get("taskId") || taskId,
            access_token: accessToken,
            route: chatLanguage,
            bot_route: activeFlowInfo.bot_route,
            flow_name: activeFlowRoute,
            address: { ipCity, ipState, ipZipCode },
          })
        }
      } catch (err) {
        console.warn("postNonLlmChat after MCQ selection:", err)
        // Retain question and validations so user can retry
        setMcqSubmissionError("Failed to submit response. Please try again.")
        // Do not mark rejected answer as received; remove the unreceived message from chat history
        const chat_history_after_send = getChatHistory()
        const cleanedHistory = chat_history_after_send.filter(chat => !(chat.msg === messageText && !chat.received))
        setChatHistory(cleanedHistory)
      } finally {
        isSubmittingMcqRef.current = false
        setIsFetchingData(false)
      }

      handleScrollToView()
    },
    [
      activeValidations,
      isFetchingData,
      strandStep,
      sessionId,
      profileToUse,
      chatLanguage,
      activeFlowRoute,
      companyBotData,
      stateMachineLength,
      connectToWebSocket,
      sendSocketMessage,
      projectIdStore,
      searchParams,
      taskId,
      accessToken,
      activeFlowInfo,
      ipCity,
      ipState,
      ipZipCode,
      handleMessagesForUser,
      getChatHistory,
      setChatHistory,
      handleMessagesForBot,
    ]
  )

  useEffect(() => {
    if (!isFlowInfoError) return

    if (flowInfoError?.response?.status === 404) {
      clearFromStorage()
      navigate(ROUTES.SHIKSHAGRAHA_REPOSITORY)
    }
  }, [flowInfoError, isFlowInfoError])

  useEffect(() => {
    setStorageFlow(activeFlowRoute)
  }, [activeFlowRoute])

  useEffect(() => {
    if (!flowInfo?.isParentFlow) return
    const activeChildren = (flowInfo.children_flows || []).filter(f => f.active)
    if (activeChildren.length === 0) {
      navigateBack()
      return
    }

    // Restore a previously selected child flow (persisted across resetChat's reload)
    // instead of always falling back to the parent's default.
    const hasValidPersistedSelection = selectedChildFlowRoute && activeChildren.some(f => f.flow_route === selectedChildFlowRoute)
    if (hasValidPersistedSelection) return

    const defaultRoute = (flowInfo.default_flow && activeChildren.find(f => f.flow_route === flowInfo.default_flow))
      ? flowInfo.default_flow
      : activeChildren[0].flow_route
    setSelectedChildFlowRoute(defaultRoute)
  }, [flowInfo, selectedChildFlowRoute])

  useEffect(() => {
    if (chatHistory.length > 1) {
      setShowHomepage(false)
      setIsOldChatOpen(true)
      setIsNewChatOpen(false)
    } else {
      setShowHomepage(true)
    }
  }, [chatHistory])

  // ========================================================================
  // SECTION: Variable Definitions
  // ========================================================================
  // const { access_token } =  getStorageSlice(STORE_NAME_CONSTANTS.USER_DATA, 'localStorage').getState();
  const { showFileInput, setShowFileInput } = useChatDataSessionStore.getState()
  const selectedLabel = {
    types: [
      { label: t("guidedReflection"), value: "normal" },
      { label: t("oneStepReflection"), value: "oneshot" },
    ],
  }
  const fileExceedText = t("fileExceedText")
  const fileSizeText = t("fileSizeText")
  let isMobile = useCustomMediaQuery("(max-width: 500px)")

  useEffect(() => {
    if (!introMessageData) return

    let message = introMessageData?.introductory_message
    if (profileToUse && firstName && firstName !== "null" && firstName !== "") {
      message = introMessageData?.introductory_message
    } else {
      message = introMessageData?.alt_introductory_message
    }
    const botName = introMessageData?.name || "Bot"

    setBotName(botName)
    setDefaultBotName(introMessageData?.default_name)
    setBotNameToDisplay(botName)

    if (isOldChatOpen) {
      getSessionInfo().then(sessionInfo => {
        if (sessionInfo && sessionInfo.length > 0) {
          setStrandStep(sessionInfo[0]?.current_step)
          if (sessionInfo[0]?.session_type) {
            setSelectedType(sessionInfo[0]?.session_type)
          }
        }
      })
    }
    if (message && firstName) {
      const words = message.split(" ")
      words.splice(1, 0, firstName)
      message = words.join(" ")
    }
    const introAlreadyInHistory = chatHistory.some(msg => msg.updated_at === "intro_msg_id" || msg.msg === message)
    if (message && !!message?.trim() && !introAlreadyInHistory && !sentences.some(msg => msg.message === message)) {
      setIntroMessage(message)
      setSentences(prev => [
        ...prev,
        {
          message: message,
          isNarrated: false,
          id: "intro_msg_id",
          audio_s3_url: introMessageData?.audio_url
        },
      ])
      setHasOverRideId("intro_msg_id")
      setIsMute(false)
      setIsNextAllowed(true)
    } else if (message && !!message?.trim()) {
      setIntroMessage(message)
    }

    if (introMessageData?.state_machine_steps?.length > 0 && stepMetadata.length === 0) {
      setStepMetadata(introMessageData.state_machine_steps)
    }

    // Initialize or clear MCQ state based on actual API response
    if (isMCQEligible(introMessageData)) {
      const hasUserMessages = Array.isArray(chatHistory) && chatHistory.some(msg => msg?.source === "user")
      if (!hasUserMessages) {
        setActiveOperationType(STATE_MACHINE_OPERATION_TYPE.NON_LLM)
        setActiveValidations(introMessageData.validations)
        setActiveBotMessage(extractMCQQuestionText(introMessageData))
      }
    } else {
      setActiveOperationType(introMessageData?.operation_type || null)
      setActiveValidations(null)
      setActiveBotMessage("")
    }

    setShouldFetchIntro(false)
    setIsLoading(false)
  }, [introMessageData])

  // Restore current MCQ when reopening an ongoing conversation
  useEffect(() => {
    const hasUserMessages = Array.isArray(chatHistory) && chatHistory.some(msg => msg?.source === "user")
    if (!hasUserMessages) return
    if (!stepMetadata || stepMetadata.length === 0) return
    if (stateMachineLength > 0 && strandStep >= stateMachineLength) return

    // Find the step metadata for the current session step
    const currentStepMeta = stepMetadata.find(s => s.step === strandStep)
    if (currentStepMeta && isMCQEligible(currentStepMeta)) {
      setActiveOperationType(STATE_MACHINE_OPERATION_TYPE.NON_LLM)
      setActiveValidations(currentStepMeta.validations)
      const qText = extractMCQQuestionText(currentStepMeta) || currentStepMeta.bot_question || ""
      setActiveBotMessage(qText)
    } else if (currentStepMeta && currentStepMeta.operation_type === STATE_MACHINE_OPERATION_TYPE.LLM) {
      setActiveOperationType(STATE_MACHINE_OPERATION_TYPE.LLM)
      setActiveValidations(null)
      setActiveBotMessage("")
    }
  }, [chatHistory, stepMetadata, strandStep, stateMachineLength])

  useEffect(() => {
    if (!companyBotData) return
    if (!activeFlowInfo) return

    const bots = companyBotData?.results
    let storedRoute = activeFlowInfo.bot_route

    if (!bots || bots.length === 0) {
      handleScrollToView()
      return
    }

    const selectedBot = bots.find(bot => bot.route === storedRoute) || bots[0] || { route: "/" }
    if (selectedBot?.statemachine_length) {
      setStateMachineLength(selectedBot.statemachine_length)
    }

    const steps = selectedBot?.state_machine_steps || introMessageData?.state_machine_steps || []
    if (steps.length > 0) {
      setStepMetadata(steps)
    }

    // Find the latest bot based on flow type
    const latestBot = bots.find(bot => bot.route === storedRoute)
    if (!latestBot) {
      handleScrollToView()
    }

    if (!activeFlowRoute || ![sessionFlowName.LoginMiStory].includes(activeFlowRoute)) {
      handleCompanyChatCall()
    }
  }, [companyBotData, introMessage, chatSessionData, activeFlowInfo])

  // ========================================================================
  // SECTION: Lifecycle & Browser Events (Execution Order: 1 - On Mount)
  // These effects run once when component mounts and set up event listeners
  // ========================================================================

  /**
   * Network monitoring - detects online/offline status and connection speed
   * Shows toast notifications for network changes
   */
  useEffect(() => {
    const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection
    let toastId = null

    const checkNetworkSpeed = () => {
      if (connection) {
        const { effectiveType, downlink } = connection
        if (effectiveType && (effectiveType === "2g" || effectiveType === "3g") && navigator.onLine) {
          if (toastId) {
            toast.dismiss(toastId)
          }
          const message = t("networkWarning")
          toastId = showNotification({
            message: message,
            type: "warning",
            options: {
              position: "top-center",
              style: { fontWeight: "bold", color: "#1D1616" },
            },
          })
        }
      }
    }

    const handleOffline = () => {
      if (toastId) {
        toast.dismiss(toastId)
      }
      toastId = toast.error(t("offlineNetwork"), {
        position: "top-center",
        style: { fontWeight: "bold", color: "#fff" },
      })
    }

    const handleOnline = () => {
      if (toastId) {
        toast.dismiss(toastId)
      }
      toastId = toast.success(t("onlineNetwork"), {
        position: "top-center",
        style: { fontWeight: "bold", color: "#1D1616" },
      })
      checkNetworkSpeed()
    }

    checkNetworkSpeed()
    connection?.addEventListener("change", checkNetworkSpeed)
    window.addEventListener("offline", handleOffline)
    window.addEventListener("online", handleOnline)

    return () => {
      connection?.removeEventListener("change", checkNetworkSpeed)
      window.removeEventListener("offline", handleOffline)
      window.removeEventListener("online", handleOnline)
    }
  }, [])

  /**
   * Browser back button handling - intercepts browser navigation
   * Shows guest popup for special flows or navigates to previous page
   */
  useEffect(() => {
    const currentFlow = activeFlowRoute
    const handleBack = () => {
      console.log("History length:", window.history.length)
      console.log("Can go back 1?", window.history.length > 1)
      console.log("Can go back 3?", window.history.length > 3)
      if ((acceptedTnc || acceptedTnc === "ONGOING") && currentFlow) {
        if (ssoNavigationTriggered && accessToken) {
          console.log("isnide navigate happens")
          navigate(-2)
        } else {
          showGuestPopup(navigateBack, stayOnPage)
        }
      } else {
        setLanguage(languageList[0].value)
        setChatLanguage(languageList[0].value)
        stopAllAudio()
        if (accessToken) {
          clearFromStorage()
          navigateSsoFlow(ssoRerouteURL)
        } else {
          navigate(ROUTES.SHIKSHALOKAM_VOICE_CHAT_LOGIN)
        }
      }
    }
    // Check if we already pushed a custom state
    if (!window.history.state?.isCustom) {
      console.log("shouldPushState is true so pushing state now.")
      window.history.pushState({ isCustom: true }, "", window.location.href)
    }

    window.addEventListener("popstate", handleBack)

    return () => {
      window.removeEventListener("popstate", handleBack)
    }
  }, [navigate, acceptedTnc])

  // ========================================================================
  // SECTION: Initial Configuration (Execution Order: 2 - On Mount & Specific Deps)
  // These effects initialize component state and configuration on mount
  // ========================================================================

  /**
   * Initialize bot name display from storage
   * Updates bot name when available in storage
   */
  useEffect(() => {
    if (botName && botName?.trim()) {
      setBotNameToDisplay(botName)
    }
  }, [botName])

  useEffect(() => {
    if (!profileToUse) {
      setCompanySlug("shikshalokamstaging")
      return
    }

    getProfileUserApi(profileToUse, accessToken).then(profile => setCompanySlug(profile?.company?.slug))
  }, [profileToUse])

  /**
   * Initialize new chat state based on existing chat history
   * Sets isNewChatOpen flag if chat history is present
   */
  useEffect(() => {
    if (chatHistory?.length !== 0) {
      setIsNewChatOpen(true)
    }
  }, [])

  /**
   * Initialize language selection for guest flows on mount
   * Handles language change and TnC acceptance for guest users
   */
  useEffect(() => {
    const handleLanguageSelect = language => {
      if (chatHistory && !chatHistory.length) {
        stopAllAudio()
        isIntroPlayed.current = false
        // setIsLoading(true)
        // setIntroMessage(null)
        setChatHistory([])
        setSentences([])
        setLangProgress("IN_PROGRESS")
        setAudioCache({})
        setLanguage(language)

        const isTncAccepted = acceptedTnc
        if (isTncAccepted && isTncAccepted !== "ONGOING") {
          setIsLoading(false)
          setAcceptedTnC(true)
          setShouldFetchIntro(true)
        } else {
          // setIsLoading(false)
        }
      }
    }
    if (chatLanguage && activeFlowRoute) {
      // setIsLoading(true)
      handleLanguageSelect(chatLanguage)
    }
  }, [chatLanguage, activeFlowRoute])

  // ========================================================================
  // SECTION: User Profile & Authentication (Execution Order: 3 - On Token Available)
  // These effects handle user authentication and profile creation
  // ========================================================================

  /**
   * Create user profile for authenticated users
   * Fetches user details, creates session, and initializes user-specific data
   */
  useEffect(() => {
    async function createUserProfile() {
      try {
        setIsLoading(true)

        const response = await createUserProfileApi({
          access_token: accessToken,
        })

        if (response) {
          const data = response.profile_details
          const userPreferredLanguage = preferredLanguage || {}
          let language = LANGUAGE_ENUMS.ENGLISH
          if (userPreferredLanguage) {
            language = userPreferredLanguage.value
          } else if (languageToUse) {
            language = languageToUse
          }
          // setStorageFlow(type)
          setChatLanguage(language)
          setLanguage(language)
          setProfileToUse(data?.id)
          if (!sessionId) {
            let session = await getSessionDetails()
            setSessionId(session.sessionid)
          }
          setFirstName(data?.first_name)
          setCompanyName(data?.company?.slug)
          setState(data?.profile_address[0]?.state)
          setIsNewChatOpen(true)
        } else {
          clearFromStorage()
          navigate(-1)
        }
      } catch (error) {
        console.error(error)
        clearFromStorage()
        navigate(-1)
      } finally {
        setIsLoading(false)
      }
    }

    if (!profileToUse && accessToken) {
      createUserProfile()
      setShouldFetchIntro(true)
      setIsStreamingComplete(true)
    }
  }, [accessToken, profileToUse])

  /**
   * Fetch chat session for Reflection flow based on projectId
   * Retrieves existing session for project-based reflections
   */
  useEffect(() => {
    async function fetchChatSession() {
      let response = null
      response = await getChatSessionApi({ projectId, sessionId }).then(res => res.data)
      if (!response) return
      if (response.results.length === 0) return
      setSessionId(response.results[0].session)
      setIsOldChatOpen(true)
      setIsNewChatOpen(false)
    }

    if (!shouldFetchChatSession) return
    fetchChatSession()
  }, [projectId, shouldFetchChatSession])

  // ========================================================================
  // SECTION: Session & Chat Configuration (Execution Order: 4 - After Auth)
  // These effects manage session state, chat visibility, and bot configuration
  // ========================================================================

  /**
   * Set up public type configuration and trigger intro fetch
   * Enables intro message fetching for public/guest flows
   */
  useEffect(() => {
    if (isShikshalokamPublicType) {
      setShouldFetchIntro(true)
      setIsStreamingComplete(true)
    }
  }, [isShikshalokamPublicType])

  /**
   * Handle chat history feature visibility and homepage display
   * Controls homepage vs chat view based on new/old chat state
   */
  useEffect(() => {
    if (shouldShowChatHistoryFeature) {
      if (isOldChatOpen === true) {
        setShouldFetchIntro(true)
        setShowHomepage(false)
      } else if (isNewChatOpen === true) {
        setShowHomepage(true)
      }
    } else {
      removeChatHistory()
    }
  }, [isOldChatOpen, isNewChatOpen])

  /**
   * Fetch chat session when old chat is opened
   * Loads existing conversation when user selects from history
   */
  useEffect(() => {
    if (isOldChatOpen === true && introMessage && chatHistory?.length === 0 && sentences?.length === 0) {
      handleChatSessionButtonClick()
    }
  }, [isOldChatOpen, introMessage, chatHistory, sentences])

  // ========================================================================
  // SECTION: Language & Bot Setup (Execution Order: 5 - When Profile Ready)
  // These effects fetch bot information and set up language-specific configuration
  // ========================================================================

  /**
   * Set language progress to complete when intro message loads
   * Marks language selection as complete after successful load
   */
  useEffect(() => {
    if (introMessage && !isLoading) {
      setLangProgress(true)
    }
  }, [isLoading, introMessage])

  // ========================================================================
  // SECTION: Story & Media Management (Execution Order: 6 - When Session Ready)
  // These effects handle story creation, media uploads, and completion
  // ========================================================================

  /**
   * Fetch story content by session ID
   * Retrieves story data and prepares editor content blocks
   */
  useEffect(() => {
    if (!sessionId) return

    async function fetchStory() {
      const story_data = await getStoryBySessionAPI(sessionId, accessToken)
      if (story_data && story_data?.length > 0 && story_data[0]) {
        setStoryData(story_data[0])
        const formatted_content = story_data[0].formatted_content
        const textBlocks = extractTextBlocks(formatted_content)
        setEditorCopyChanges(textBlocks)
        setNoStoryFound(false)
        setShowFileInput(true)
        setIsLoading(false)
      } else {
        setIsLoading(false)
        if (!llmError) {
          setNoStoryFound(true)
        }
      }
    }

    fetchStory()
  }, [sessionId])

  /**
   * Fetch media files associated with story
   * Loads images and media items included in the story
   */
  useEffect(() => {
    const fetchMedia = async () => {
      if (storyData && storyData?.id !== "") {
        if (accessToken) {
          openModal()
        }
        const story_id = storyData?.id
        const tempMediaArr = []
        setIsImageUploading(true)

        try {
          const data = await getStoryAllMedia({
            data: {
              story: story_id,
            },
          })

          for (let item of Object.values(data?.results || [])) {
            if (item.include_in_story) {
              tempMediaArr.push(item)
            }
          }
          setFiles(tempMediaArr)
          setIsImageUploading(false)
        } catch (error) {
          console.error("Error fetching story media:", error)
          setIsImageUploading(false)
        }
      }
    }

    fetchMedia()

    return () => { }
  }, [accessToken, storyData])

  /**
   * Trigger story completion when conversation reaches end
   * Calls end-story API when all state machine steps complete
   * * DO NOT END STORY FOR PARENT PERCEPTION SURVEY
   */
  useEffect(() => {
    if (!activeFlowInfo) return

    if (activeFlowInfo.create_story === "none") {
      return
    }

    if (!endStoryMutation.isPending && isStreamingComplete && stateMachineLength && strandStep >= stateMachineLength && noStoryFound && (!llmError || llmError === "") && acceptedTnc && acceptedTnc !== "ONGOING") {
      callEndStory()
    }
  }, [isStreamingComplete, accessToken, stateMachineLength, languageToUse, noStoryFound, activeFlowRoute, sentences])

  /**
   * * Display Popup for the flows where end story api is not being called
   */
  useEffect(() => {
    let survey_title = "PPsCompletionMessage"
    let dynamic_survey_title

    const paramsMap = {
      [sessionFlowName.ShikshaSamvad]: "shiksha_samvad_",
      [sessionFlowName.DelhiShikshaSamvad]: "delhi_shiksha_",
      [sessionFlowName.OdishaYouth]: "odisha_youth_",
      [sessionFlowName.OdishaYouthAI]: "odisha_youth_",
      [sessionFlowName.StudyTeacherInterview]: "fgd_teacher_",
      [sessionFlowName.StakeholderFGD]: "stakeholder_fgd_",
      [sessionFlowName.BiharStudentFGD]: "bihar_student_fgd_",
      [sessionFlowName.CommunityFGD]: "bihar_student_fgd_",
      [sessionFlowName.XylemX_entrepreneurship_development]: "xylemx_entrepreneurship_development_",
      [sessionFlowName.PPPI_BOT_1]: "pppi_",
      [sessionFlowName.PPPI_Set_2]: "pppi_",
      [sessionFlowName.Bihar_PTM]: "bihar_ptm_",
      [sessionFlowName.Parent_Voice]: "pppi_",
      [sessionFlowName.General_Public_Voice]: "general_public_voice_",
      [sessionFlowName.One_Million_Youth]: "one_million_youth_",
    }

    if (paramsMap[activeFlowRoute]) {
      dynamic_survey_title = paramsMap[activeFlowRoute] + survey_title
    } else {
      dynamic_survey_title = survey_title
    }

    const isLastMessageFromBot = chatHistory.length > 0 && chatHistory[chatHistory.length - 1]?.source === CONVERSATION_USER_TYPES.BOT
    const isFlowComplete =
      activeFlowRoute &&
      activeFlowInfo?.create_story === "none" &&
      isStreamingComplete &&
      stateMachineLength &&
      strandStep >= stateMachineLength &&
      isLastMessageFromBot

    if (!isFlowComplete) return

    // Success page: redirect when the bot config provides a safe path
    if (redirectedRef.current) return
    // Wait for the bot config. If the request failed, fall through to the popup.
    if (!companyBotData && !isCompanyBotError) return

    const bot =
      companyBotData?.results?.find(b => b.route === activeFlowInfo?.bot_route) ||
      companyBotData?.results?.[0]
    const redirectPath = bot?.other_params?.on_success_redirect_uri

    if (isSafeRelativePath(redirectPath)) {
      redirectedRef.current = true
      stopAllAudio()
      const url = new URL(redirectPath, window.location.origin)
      url.searchParams.set("language", (chatLanguage || "en").toLowerCase())
      url.searchParams.set("flow", activeFlowRoute)
      navigate(url.pathname + url.search, { replace: true })
      return
    }


    // Fallback: existing popup, unchanged
    Swal.fire({
      title:t([`config.${activeFlowRoute}.${survey_title}`, `config.default.${survey_title}`, dynamic_survey_title]),
      showCancelButton: false,
      confirmButtonText: t([`config.${activeFlowRoute}.PPsCompletionCTA`, `config.default.PPsCompletionCTA`,"PPsCompletionCTA"]),
      showConfirmButton: ![sessionFlowName.DelhiShikshaSamvad, sessionFlowName.OdishaYouth, sessionFlowName.OdishaYouthAI, sessionFlowName.TelanganaPTMPilot, sessionFlowName.Bihar_PTM].includes(activeFlowRoute),
      showCloseButton: false,
      allowEscapeKey: false,
      allowOutsideClick: false,
      imageUrl: "https://static-media.gritworks.ai/fe-images/PNG/Shikshalokam/check-mark.png",
      imageHeight: "100",
    }).then(result => {
      if (result.isConfirmed) {
        clearFromStorage()
        setLanguage(LANGUAGE_ENUMS.ENGLISH)
        setChatLanguage(LANGUAGE_ENUMS.ENGLISH)
        setHasSelectedLanguage(false)
        stopAllAudio()
        navigate({
          pathname: ROUTES.SHIKSHAGRAHA_REPOSITORY,
          search: activeFlowRoute ? new URLSearchParams({ flow: activeFlowRoute }).toString() : "",
        })
        window.location.reload()
      }
    })
  }, [isStreamingComplete, strandStep, stateMachineLength, activeFlowRoute, chatHistory, activeFlowInfo, storageFlow, companyBotData, isCompanyBotError, chatLanguage])

  // ========================================================================
  // SECTION: UI State Management (Execution Order: 7 - Throughout Lifecycle)
  // These effects manage UI state, modals, and visual feedback
  // ========================================================================

  /**
   * Control body scroll overflow based on loading and modal states
   * Prevents background scrolling when modals or loaders are active
   */
  useEffect(() => {
    if (isLoading || endStoryMutation.isPending || isModalOpen || acceptedTnc === "ONGOING") {
      document.body.style.overflowY = "hidden"
    } else {
      document.body.style.overflowY = "auto"
    }

    return () => {
      document.body.style.overflowY = "auto"
    }
  }, [isLoading, endStoryMutation.isPending, isModalOpen])

  /**
   * Auto-dismiss file upload error messages after 5 seconds
   * Clears error text to improve user experience
   */
  useEffect(() => {
    const textErrorTime = setTimeout(() => {
      setFileErrorText("")
    }, 5000)

    return () => {
      clearTimeout(textErrorTime)
    }
  }, [fileErrorText])

  /**
   * Track voice recording duration with timer
   * Updates recording time counter every second during recording
   */
  useEffect(() => {
    if (hasStartedRecording) {
      const id = setInterval(() => {
        setSeconds(prev => prev + 1)
      }, 1000)
      setIntervalId(id)
    } else {
      clearInterval(intervalId)
      setSeconds(0)
    }

    return () => clearInterval(intervalId)
  }, [hasStartedRecording])

  /**
   * Dynamically adjust textarea height based on content
   * Provides better UX by expanding textarea as user types
   */
  useEffect(() => {
    if (textAreaRef.current) {
      textAreaRef.current.style.height = "auto"
      textAreaRef.current.style.height = `${textAreaRef.current.scrollHeight}px`
    }
  }, [textMessage])

  // ========================================================================
  // SECTION: Chat History & Messages (Execution Order: 8 - During Conversation)
  // These effects manage chat messages, recordings, and scroll behavior
  // ========================================================================

  /**
   * Update chat history index and trigger scroll to view
   * Keeps track of last bot message and scrolls to latest message
   */
  useEffect(() => {
    lastBotMessageIndex.current = chatHistory?.length - 1
    if (!showFileInput) handleScrollToView()
  }, [chatHistory])

  /**
   * Scroll to end of page when file input section appears
   * Ensures user sees upload controls after story completion
   */
  useEffect(() => {
    if (!isLoading && showFileInput && acceptedTnc !== "ONGOING") {
      endPageToScrollRef.current?.scrollIntoView({ behavior: "smooth" })
    }
  }, [isLoading, showFileInput, acceptedTnc])

  /**
   * Attach audio recordings to user messages in chat history
   * Updates latest user message with voice recording data
   */
  useEffect(() => {
    const chat_history = getChatHistory()
    const lastMsg = chat_history[chat_history?.length - 1]
    if (!!recordings?.length && lastMsg?.source !== "bot") {
      const updatedChatHistory = [...chat_history]
      updatedChatHistory[chat_history?.length - 1] = {
        ...updatedChatHistory[chat_history?.length - 1],
        recording: recordings[recordings?.length - 1],
      }
      setChatHistory(updatedChatHistory)
    }
    return () => { }
  }, [recordings, setChatHistory, getChatHistory])

  /**
   * Reset recognition text and trigger state after processing
   * Manages voice recognition cleanup after message processing
   */
  useEffect(() => {
    try {
      if (!!trigger && !!reconText) {
        setReconText("")
        setTrigger(false)
      }
    } catch (error) {
      console.error({ error })
    }
  }, [reconText, trigger, recordings])

  // ========================================================================
  // SECTION: Audio & TTS Management (Execution Order: 9 - During Message Playback)
  // These effects handle text-to-speech, audio playback, and speaker controls
  // ========================================================================

  /**
   * Control audio mute/unmute state
   * Toggles audio muting based on user preference
   */
  useEffect(() => {
    if (audioRef?.current) {
      if (isMute) {
        audioRef.current.muted = true
      } else {
        audioRef.current.muted = false
      }
    }
  }, [isMute])

  /**
   * Auto-play audio for bot messages when streaming completes
   * Automatically triggers TTS playback for new bot responses
   */
  useEffect(() => {
    let shouldPlay = false
    if (showFileInput) {
      shouldPlay = true
    } else if ((noStoryFound || noStoryFound === null) && !isIntroMessageLoading && !isLoading && !endStoryMutation.isPending) {
      const currentFlow = activeFlowRoute

      if (currentFlow) {
        if (chatHistory.length > 0) {
          if (isStreamingComplete && chatHistory[chatHistory.length - 1]?.source === "bot") {
            shouldPlay = true
          }
        } else {
          shouldPlay = true
        }
      } else if (chatHistory && chatHistory.length > 0 && chatHistory[chatHistory.length - 1]?.source === "bot" && !isIntroMessageLoading && !isLoading && !endStoryMutation.isPending) {
        shouldPlay = true
      }
    }
    if (isStreamingComplete && shouldPlay && !endStoryMutation.isPending && !isLoading && !isPdfDownloading && isMute && !didUserMute && acceptedTnc && acceptedTnc !== "ONGOING" && !isIntroMessageLoading) {
      const speakerButtons = document.querySelectorAll(".button-11.button-3")
      const lastSpeakerButton = speakerButtons[speakerButtons.length - 1]

      if (lastSpeakerButton) {
        lastSpeakerButton.click()
      }
    }
  }, [isStreamingComplete, showFileInput, showHomepage, endStoryMutation.isPending, isLoading, isPdfDownloading, storyData, chatHistory, isMute, didUserMute, acceptedTnc, isIntroMessageLoading, noStoryFound])

  // TODO: Code needs to be removed
  useEffect(() => {
    let unnarratedMessages = sentences.filter(x => !x?.isNarrated)
    console.log("sentences >>>", sentences, unnarratedMessages)
  }, [sentences])

  /**
   * Process TTS requests for unnarrated bot messages
   * Converts text to speech for messages not yet played aloud
   */
  useEffect(() => {
    let unnarratedMessages = sentences.filter(x => !x?.isNarrated)
    let hasUnnarratedMessages = !!unnarratedMessages?.length
    let sourceLanguage = languageToUse
    if (acceptedTnc === "ONGOING") {
      return () => { }
    }

    if (isNextAllowed && hasUnnarratedMessages && !isLoading && !endStoryMutation.isPending && activeFlowInfo) {
      handleAI4BharatTTSRequest(unnarratedMessages[0].message, unnarratedMessages[0].id, sourceLanguage, unnarratedMessages[0].audio_s3_url)
    }

  }, [isNextAllowed, sentences, languageToUse, isLoading, endStoryMutation.isPending, acceptedTnc, activeFlowInfo])

  // ========================================================================
  // SECTION: Editor Management (Execution Order: 10 - When Modal Opens)
  // These effects initialize and manage the EditorJS instance for story editing
  // ========================================================================

  /**
   * Initialize EditorJS when modal opens with story data
   * Configures editor with flow-specific content (challenges/solutions or Q&A)
   */
  useEffect(() => {
    if (!!editorCopyChanges && isModalOpen && storyData) {
      let parsed_content = getEditorContentBlocks(storyData?.other_params, activeFlowInfo?.editor_config, editorCopyChanges)

      if (!document.getElementById("editorjs")) {
        return
      }

      const _editor = new EditorJS({
        holder: "editorjs",
        placeholder: t("editorPlaceholder"),
        autofocus: true,
        hideToolbar: true,
        tools: {
          header: {
            class: Header,
            inlineToolbar: false,
          },
          list: {
            class: List,
            inlineToolbar: false,
            config: {
              defaultStyle: "unordered",
            },
          },
        },
        onReady: () => {
          setEditor(_editor)
          const style = document.createElement("style")
          style.innerHTML = `
            .ce-toolbar__plus, .ce-toolbar__actions { display: none !important; }
            .ce-popover, .ce-settings, .ce-settings__button { display: none !important; }
            .ce-block--selected .ce-block__drag-handle { display: none !important; }
            .ce-inline-toolbar { display: none !important; }
            .ce-block--selected { outline: none !important; }

            /* Style for spacer blocks */
            .spacer-block {
              min-height: 0.75rem !important;
              background: transparent !important;
              border: none !important;
              pointer-events: none !important;
              user-select: none !important;
              cursor: default !important;
              margin: 0.5rem 0 !important;
              position: relative;
            }

            .spacer-block .ce-paragraph {
              pointer-events: none !important;
              user-select: none !important;
              outline: none !important;
              cursor: default !important;
              opacity: 0 !important;
              min-height: 0.75rem !important;
            }

            .spacer-block::before {
              content: '';
              display: block;
              width: 100%;
              height: 1px;
              background-color: #e5e7eb;
              position: absolute;
              top: 50%;
              left: 0;
              transform: translateY(-50%);
            }

            /* Add visual separation after answer paragraphs */
            .answer-paragraph {
              margin-bottom: 0.5rem !important;
              padding-bottom: 0.5rem !important;
            }

            /* Question header styling */
            .question-header {
              color: #374151 !important;
              font-weight: bold !important;
              margin-top: 2rem !important;
              margin-bottom: 1rem !important;
            }

            .question-header:first-child {
              margin-top: 0 !important;
            }

            /* Non-deletable block styling */
            .non-deletable {
              position: relative;
            }

            .non-deletable::after {
              content: '';
              position: absolute;
              top: 0;
              left: 0;
              right: 0;
              bottom: 0;
              pointer-events: none;
              z-index: 1;
            }
          `
          document.head.appendChild(style)
          setTimeout(() => {
            const editorConfig = activeFlowInfo?.editor_config
            const domBlocks = document.querySelectorAll(".ce-block")

            domBlocks.forEach(block => {
              const headerEl = block.querySelector(".ce-header")
              const paragraphEl = block.querySelector(".ce-paragraph")

              if (headerEl && editorConfig?.type === EDITOR_CONFIG_TYPE.HEADER_LIST_SECTIONS) {
                headerEl.setAttribute("contenteditable", "false")
                headerEl.style.pointerEvents = "none"
                headerEl.style.color = "#374151"
                headerEl.style.fontWeight = "bold"
              } else if (headerEl && editorConfig?.type === EDITOR_CONFIG_TYPE.QA) {
                headerEl.setAttribute("contenteditable", "false")
                headerEl.style.pointerEvents = "none"
                headerEl.style.color = "#374151"
                headerEl.style.fontWeight = "bold"
                headerEl.classList.add("question-header")

                block.classList.add("non-deletable")
                block.setAttribute("data-readonly", "true")

                const preventDeletion = e => {
                  if (e.key === "Backspace" || e.key === "Delete") {
                    e.preventDefault()
                    e.stopPropagation()
                    return false
                  }
                }

                block.addEventListener("keydown", preventDeletion, true)
                headerEl.addEventListener("keydown", preventDeletion, true)
                block.addEventListener(
                  "contextmenu",
                  e => {
                    e.preventDefault()
                    return false
                  },
                  true
                )
                block.style.userSelect = "none"
                block.style.webkitUserSelect = "none"
                block.style.mozUserSelect = "none"
                block.style.msUserSelect = "none"
              } else if (paragraphEl && editorConfig?.type === EDITOR_CONFIG_TYPE.QA) {
                const paragraphText = paragraphEl.textContent || paragraphEl.innerText || ""
                const isEmpty = !paragraphText.trim() || paragraphText === "​" || paragraphText === " "

                const prevBlock = block.previousElementSibling
                const prevPrevBlock = prevBlock?.previousElementSibling
                const isPrevBlockAnswer = prevBlock?.querySelector(".ce-paragraph")
                const isPrevPrevBlockQuestion = prevPrevBlock?.querySelector(".ce-header")

                if (isEmpty && isPrevBlockAnswer && isPrevPrevBlockQuestion) {
                  block.classList.add("spacer-block")
                  paragraphEl.setAttribute("contenteditable", "false")
                  paragraphEl.style.pointerEvents = "none"
                  paragraphEl.style.userSelect = "none"
                  paragraphEl.style.cursor = "default"

                  const preventInteraction = e => {
                    e.preventDefault()
                    e.stopPropagation()
                    e.stopImmediatePropagation()
                    return false
                  }

                  block.addEventListener("click", preventInteraction, true)
                  block.addEventListener("mousedown", preventInteraction, true)
                  block.addEventListener(
                    "focus",
                    e => {
                      e.preventDefault()
                      e.stopPropagation()
                      if (e.target.blur) e.target.blur()
                      return false
                    },
                    true
                  )
                  block.addEventListener("keydown", preventInteraction, true)
                  block.addEventListener("keyup", preventInteraction, true)
                  block.addEventListener("input", preventInteraction, true)

                  block.style.userSelect = "none"
                  block.style.webkitUserSelect = "none"
                  block.style.mozUserSelect = "none"
                  block.style.msUserSelect = "none"
                }
              }
            })
          }, 500)
        },
        defaultBlock: EDITOR_BLOCK_TYPE.PARAGRAPH,
        data: {
          blocks: parsed_content.length > 0 ? parsed_content : [{ type: EDITOR_BLOCK_TYPE.PARAGRAPH, data: { text: "" } }],
        },
        onChange: async (api, event) => {
          setIsSaving(false)
          const savedData = await api.saver.save()

          const filteredBlocks = savedData.blocks.filter((block, index) => {
            if (block.type === EDITOR_BLOCK_TYPE.PARAGRAPH) {
              const isEmpty = !block.data.text.trim() || block.data.text === "​" || block.data.text === " "
              return !isEmpty
            }
            return true
          })

          const imageBlocks = filteredBlocks.filter(block => block.type === "image")
          if (!isInitialLoadRef.current) {
            if (storyMediaIdArray?.length !== imageBlocks?.length) {
              for (let i = 0; i < storyMediaIdArray?.length; i++) {
                const storyFile = storyMediaIdArray[i]
                let fileFound = false
                for (let j = 0; j < imageBlocks?.length; j++) {
                  if (storyFile?.file === imageBlocks[j]?.data?.url) {
                    fileFound = true
                    break
                  }
                }
                if (!fileFound) {
                  partialMediaUpdate(storyFile?.id)
                }
              }
            }
          }
        },
      })
    }

    return () => {
      if (!!Object.keys(editor || {})?.length) editor.destroy()
    }
  }, [editorCopyChanges, isModalOpen, storyData])

  const formatTime = secs => {
    const minutes = Math.floor(secs / 60)
    const seconds = secs % 60
    return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
  }

  async function callEndStory(hasClickedOnRegenerate = false) {
    let endStoryResponse
    if ((isStreamingComplete && strandStep >= stateMachineLength) || hasClickedOnRegenerate) {
      try {
        setIsLoading(true)

        let sourceLanguage = preferredLanguage?.value || languageToUse
        endStoryResponse = await endStoryMutation.mutateAsync({
          token: accessToken,
          data: {
            session: sessionId,
            profile_id: profileToUse,
            stage: "COMPLETED",
            flow: activeFlowRoute,
            language: sourceLanguage,
          },
        })

        if (endStoryResponse?.id) {
          setFiles([])
          setShowFileInput(true)
          setLlmError("")
          window.location.reload()
        } else {
          setLlmError(endStoryResponse?.error_message)
          setIsLoading(false)
        }
      } catch (error) {
        console.error("Error completing the story:", error)
        setLlmError(error?.response?.data?.error_message)
        setIsLoading(false)
      } finally {
        setNoStoryFound(false)
      }
    }
  }

  const navigateBack = () => {
    let rerouteUrl = previousUrl
    const currentFlow = storageFlow
    stopAllAudio()
    if (accessToken) {
      console.log("clearing storage")
      clearFromStorage()
      navigateSsoFlow(ssoRerouteURL)
      return
    }
    console.log("clearing storage")
    clearFromStorage()
    setLanguage(LANGUAGE_ENUMS.ENGLISH)
    setChatLanguage(LANGUAGE_ENUMS.ENGLISH)
    setHasSelectedLanguage(false)
    if (rerouteUrl && rerouteUrl !== null && rerouteUrl !== undefined && rerouteUrl !== "") {
      window.location.href = rerouteUrl
    } else {
      navigate({
        pathname: ROUTES.SHIKSHAGRAHA_REPOSITORY,
        search: currentFlow ? new URLSearchParams({ flow: currentFlow }).toString() : "",
      })
      window.location.reload()
    }
  }

  function navigateSsoFlow(rerouteURL) {
    console.log("navigating -2")
    navigate(-2)
  }

  function stayOnPage() {
    window.history.pushState(null, "", window.location.href)
  }

  const handleDownloadStop = () => {
    setTriggerDownload(false)
    setIsLoading(false)
    setIsPdfDownloading(false)
    window.location.reload()
  }

  async function resetChat(e) {
    if (e) {
      e.preventDefault()
    }
    setIsLoading(true)
    removeChatHistory()
    setIsOldChatOpen(false)
    setIsNewChatOpen(true)
    setShowFileInput(false)
    setLlmError("")
    setSessionId(null)
    setStrandStep(null)
    const session = await getSessionDetails()
    setSessionId(session.sessionid)
    setIsChatVisible(false)
    setChatbotClickedOn("")
    setShowHomepage(true)
    setIsLoading(false)
    // Reset the audio mute preference when a new chat is started.
    setDidUserMute(false)

    window.location.reload()
  }

  const handleChildFlowChange = e => {
    const newRoute = e.target.value

    // `introMessage` is persisted, and resetChat's reload does not clear it the
    // way removeChatHistory clears the transcript. Left in place, the reloaded
    // page seeds the outgoing sub-flow's welcome message into the new chat
    // before the incoming one is fetched, leaving the greeting one switch
    // behind. Clearing it here reproduces the first-load state, which is where
    // the greeting already resolves correctly.
    const switchToChildFlow = () => {
      setIntroMessage(null)
      setSelectedChildFlowRoute(newRoute)
      resetChat()
    }

    if (chatHistory.length > 0) {
      showGuestPopup(switchToChildFlow, stayOnPage)
    } else {
      switchToChildFlow()
    }
  }

  async function getSessionInfo() {
    let currentSession = sessionId
    try {
      const response = await getChatSessionApi({ sessionId: currentSession })
      return response?.data?.results
    } catch (error) {
      console.error("Error fetching AI4Bharat audio:", error)
      throw error
    }
  }

  // ========================================================================
  const closeModal = () => {
    setIsModalOpen(false)
  }

  const openModal = () => {
    setIsModalOpen(true)
  }

  function handleScrollToView() {
    if (acceptedTnc === "ONGOING") return
    try {
      document?.querySelector("#last-chat-boundary")?.scrollIntoView({
        behavior: "smooth",
      })
    } catch (error) {
      console.error({ error })
    }
  }

  // safe check for relative path to avoid SSRF attacks

  function isSafeRelativePath(p) {
    return typeof p === "string" && p.startsWith("/") && !p.startsWith("//")
  }

  const pdfDownloadSidebar = async sessionid => {
    try {
      setIsLoading(true)
      setIsPdfDownloading(true)

      const story = await getStoryBySessionAPI(sessionid, accessToken)

      const story_media = story[0]?.story_media
      const pdfMedia = story_media?.filter(media => media.media_type === "application/pdf") || []

      const pdfFileName = story[0]?.title + ".pdf"
      const fileUrl = pdfMedia[0]?.public_url

      if (fileUrl && pdfFileName) {
        const response = await fetch(fileUrl)

        if (response.ok) {
          const reader = response.body.getReader()
          const chunks = []

          while (true) {
            const { done, value } = await reader.read()
            if (done) break
            chunks.push(value)
          }

          const blob = new Blob(chunks)
          const a = document.createElement("a")
          const url = window.URL.createObjectURL(blob)
          a.href = url
          a.download = pdfFileName
          document.body.appendChild(a)
          a.click()

          document.body.removeChild(a)
          window.URL.revokeObjectURL(url)
        } else {
          console.error("Network response was not ok.")
        }
      } else {
        console.error("No PDF media found or invalid file URL.")
      }
    } catch (error) {
      setIsLoading(false)
      console.error("Error downloading file:", error)
    } finally {
      setIsPdfDownloading(false)
      setIsLoading(false)
    }
  }

  async function getCompanyChatApi(currentSession) {
    const resp = await apiClient.get(`/api/companychat/?session=${currentSession}`)
    return resp
  }

  const handleOnInputText = e => {
    e.preventDefault()
    setTextMessage(e.target.value)

    if (e.target.value.trim() === "") {
      setIsRecognizing(false)
      setHasStartedListening(false)
    }
  }

  const handleAI4BharatTTSRequest = async (text, id, sourceLanguage, audio_s3_url) => {
    try {
      if (!activeFlowInfo?.bot_route) return

      console.log({ audio_s3_url })

      if (id === "intro_msg_id" && isIntroPlayed.current === true) {
        return
      }
      if (id === "intro_msg_id") {
        isIntroPlayed.current = true
      }
      let cachedAudioUrl = audioCache[id]
      let audio_result = ""
      let audio

      if (!sourceLanguage) {
        sourceLanguage = "en"
      }

      let storedRoute = activeFlowInfo.bot_route

      if (!hasOverRideId) {
        handleMessagesForBot(text, audio_s3_url)
      }

      // User has disabled audio for this session: never call the TTS API.
      // Mark the message as narrated so the chat flow continues normally.
      if (didUserMute) {
        setSentences(prev => {
          let all_sentences = [...prev]
          return all_sentences.map(x => ({ ...x, isNarrated: true }))
        })
        setIsNextAllowed(true)
        setHasOverRideId(null)
        return
      }

      if (isMute && !hasOverRideId) {
        setSentences(prev => {
          let all_sentences = [...prev]
          return all_sentences.map(x => ({ ...x, isNarrated: true }))
        })
        setIsNextAllowed(true)
        setHasOverRideId(null)
        return
      }

      if (!cachedAudioUrl && audio_s3_url) {
        try {
          const audio_result = await fetchAudioUrlAsBase64(audio_s3_url)
          cachedAudioUrl = `data:audio/wav;base64,${audio_result}`
          setAudioCache(prevCache => ({
            ...prevCache,
            [id]: cachedAudioUrl,
          }))
        } catch (error) {
          console.error("Error fetching audio_s3_url, falling back to TTS:", error)
        }
      }

      if (!cachedAudioUrl) {
        audio_result = await getAI4BharatAudioApi(text, sourceLanguage, storedRoute)
        if (!audio_result?.length) {
          setSentences(prev => prev.map(x => ({ ...x, isNarrated: true })))
          setIsNextAllowed(true)
          setHasOverRideId(null)
          return
        }
        if (audio_result?.length) {
          cachedAudioUrl = `data:audio/wav;base64,${audio_result}`
          setAudioCache(prevCache => ({
            ...prevCache,
            [id]: cachedAudioUrl,
          }))
        }
      }

      if (cachedAudioUrl) {
        if (audioRef.current) {
          audioRef.current.pause()
          audioRef.current.currentTime = 0
        }
        audioRef.current = new Audio(cachedAudioUrl)
        audio = audioRef.current

        audio.onplay = () => {
          setIsNextAllowed(false)
        }

        audio.onended = () => {
          setSentences(prev => {
            let all_sentences = JSON.parse(JSON.stringify([...prev]))
            let index = prev.findIndex(x => x.id === id)
            if (index > -1) all_sentences[index].isNarrated = true
            return all_sentences
          })
          setIsNextAllowed(true)
          setHasOverRideId(null)
        }

        try {
          await audio.play()
        } catch (error) {
          console.error("Error playing audio:", error)
          setSentences(prev => {
            let all_sentences = JSON.parse(JSON.stringify([...prev]))
            let index = prev.findIndex(x => x.id === id)
            if (index > -1) all_sentences[index].isNarrated = true
            return all_sentences
          })
          setIsNextAllowed(true)
          setHasOverRideId(null)
        }
      }
    } catch (error) {
      console.error("Error in handleAI4BharatTTSRequest:", error)
      handleOnStopSpeaking()
    }
  }

  const isTyping = !!textMessage.trim()

  const handleOnSpeaking = async (text, id, staticMsg, hasClickedOnSpeaker = false) => {
    try {
      try {
        if (!!audioRef.current) await audioRef.current.pause()
      } catch (error) {
        console.error({ error })
      }
      if (id === "intro_msg_id") {
        isIntroPlayed.current = false
      }
      setHasOverRideId(id)
      setIsNextAllowed(true)
      const messageToPlay = staticMsg ? staticMsg : chatHistory.find(message => message.updated_at === id)
      setSentences(prev => {
        return [
          {
            message: messageToPlay?.msg,
            source: "bot",
            isNarrated: false,
            id: id,
            audio_s3_url: messageToPlay?.audio_s3_url,
          },
        ]
      })
    } catch (error) {
      console.error({ error })
    }
  }

  const isSilentAudio = async (blob, silenceThreshold = 0.01) => {
    const audioContext = new (window.AudioContext || window.webkitAudioContext)()
    const arrayBuffer = await blob.arrayBuffer()
    const audioBuffer = await audioContext.decodeAudioData(arrayBuffer)
    const rawData = audioBuffer.getChannelData(0)

    const rms = Math.sqrt(rawData.reduce((acc, val) => acc + val * val, 0) / rawData.length)
    console.log("RMS (volume):", rms)

    return rms < silenceThreshold
  }

  const startRecording = () => {
    if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      handleOnStopSpeaking()
      navigator.mediaDevices
        .getUserMedia({ audio: true })
        .then(stream => {
          const options = {
            mimeType: "audio/webm;codecs=opus",
            audioBitsPerSecond: 16000,
          }
          const recorder = new MediaRecorder(stream, options)
          setMediaRecorder(recorder)

          const localAudioChunks = []

          recorder.start()
          setHasStartedRecording(true)

          recorder.ondataavailable = event => {
            localAudioChunks.push(event.data)
          }

          recorder.onstop = async () => {
            if (localAudioChunks.length > 0) {
              const audioBlob = new Blob(localAudioChunks, {
                type: "audio/webm;codecs=opus",
              })
              const isSilent = await isSilentAudio(audioBlob, 0.02)

              if (!audioBlob || isSilent) {
                showNotification({
                  message: t("asrError"),
                  type: "error",
                  options: {
                    position: "top-center",
                    autoClose: 6000,
                    style: { fontWeight: "bold" },
                  },
                })
                return
              }

              setIsFetchingData(true)
              try {
                let transcriptResult = ""
                let s3Url = await handleS3Upload(audioBlob, `${Date.now()}`, `chatbot/companychat/${sessionId}/`, storyData)
                if (!s3Url || s3Url === "") {
                  transcriptResult = t("asrError")
                }
                setAsrAudio(prev => [...prev, s3Url])
                let storedRoute = activeFlowInfo.bot_route
                transcriptResult = await ai4BharatASRApi(s3Url, languageToUse, storedRoute)
                if (!transcriptResult || transcriptResult === "") {
                  showNotification({
                    message: t("asrError"),
                    type: "error",
                    options: {
                      position: "top-center",
                      autoClose: 6000,
                      style: { fontWeight: "bold" },
                    },
                  })
                } else {
                  setTextMessage(prev => {
                    if (prev && prev.trim().length > 0) {
                      return prev.trimEnd() + " " + transcriptResult
                    }
                    return transcriptResult
                  })
                }
              } catch (error) {
                console.error("Error transcribing recorded audio:", error)
                showNotification({
                  message: t("asrError"),
                  type: "error",
                  options: {
                    position: "top-center",
                    autoClose: 6000,
                    style: { fontWeight: "bold" },
                  },
                })
              } finally {
                setIsFetchingData(false)
              }
            } else {
              console.warn("No audio chunks were recorded.")
              setIsFetchingData(false)
            }
          }
        })
        .catch(err => {
          console.error("Error accessing microphone:", err)
          setIsFetchingData(false)
        })
    } else {
      console.warn("getUserMedia not supported on your browser!")
    }
  }

  const stopRecording = () => {
    if (mediaRecorder) {
      mediaRecorder.stop()
      setHasStartedRecording(false)
    }
  }

  function downloadPdf() {
    let current_company = companyName ? companyName : null
    let currentState = userState ? userState : null
    if (!currentState) {
      currentState = cookies.get("state")
    }
    if (!current_company) {
      current_company = cookies.get("company")
    }

    return <PdfDownloader key={new Date().getTime()} storyData={storyData} isShikshalokam={true} downloadTriggered={triggerDownload} handleDownloadStop={handleDownloadStop} storyMediaArr={files} currentState={currentState} current_company={current_company} />
  }

  function handleAcceptTnC() {
    setAcceptedTnC(true)
    setShouldFetchIntro(true)
  }

  return (
    <>
      {acceptedTnc === "ONGOING" && !isLoading && shouldFetchChatSession
        && <PrivacyPolicyPopup tncText={t([`config.${activeFlowRoute}.tncText`, `config.default.tncText`, tncText])} onAccept={handleAcceptTnC} />
      }

      {chatLanguage && acceptedTnc === "ONGOING" && !isLoading && activeFlowRoute && !shouldFetchChatSession && <PrivacyPolicyPopup tncText={t([`config.${activeFlowRoute}.tncText`, `config.default.tncText`, tncText])} onAccept={handleAcceptTnC} useStaticText={false} />}
      <div className={`div27`}>
        <div className={isMobile ? "div30_a" : "div30"}>
          <MainHeader
            isMobileFirst={isMobile}
            showTheDots={false}
            displayNewSessionButton={![sessionFlowName.ShikshaSamvad, sessionFlowName.DelhiShikshaSamvad, sessionFlowName.OdishaYouth, sessionFlowName.OdishaYouthAI, sessionFlowName.TelanganaPTMPilot, sessionFlowName.Bihar_PTM].includes(activeFlowRoute)}
            content={
              <>
                {flowInfo?.isParentFlow && <CustomFormData layOut={2} selectID="selectedTypeID" selectName="selectedType" selectOptions={(flowInfo.children_flows || []).filter(f => f.active).map(f => ({ label: f.flow_name, value: f.flow_route }))} selectValue={selectedChildFlowRoute} selectClassName="div31" selectOnChange={handleChildFlowChange} showDefaultDropdownText={false} />}



                <button
                  onClick={async e => {
                    if (accessToken) {
                      await resetChat(e)
                    } else {
                      showGuestPopup(() => {
                        setBotName(null)
                        resetChat()
                      }, stayOnPage)
                    }
                  }}
                  className="div32"
                >
                  <div className="div8">+</div>
                </button>
              </>
            }
          />
        </div>
      </div>
      {(isInitialising || isLoading || (!introMessageData && !introMessage) || endStoryMutation.isPending) && (
        <div className="loader-load-spinner">
          <div className="div67">
            <BiLoader className="loader-rotate-loader loader-icon" />
            {isPdfDownloading && (
              <div className="div68">
                <label className="form-label label1">{t("downloadLoader")}</label>
              </div>
            )}
            {endStoryMutation.isPending && (
              <div className="div69 text-center">
                <h2 className="form-label label1 font-bold text-lg sm:text-2xl text-center">
                  {activeFlowRoute && t([`config.${activeFlowRoute}.storyLoaderHeading`, `config.default.storyLoaderHeading`, storyLoaderHeading])}
                </h2>
                <label className="form-label label1 text-center">{t([`config.${activeFlowRoute}.storyLoaderLabel`, `config.default.storyLoaderLabel`, storyLoaderLabel])}</label>
              </div>
            )}
          </div>
        </div>
      )}
      {storyData &&
        isModalOpen &&
        (accessToken ? (
          <ReportEditorAuth title={storyData?.title} name={firstName} location={storyData?.location} onSave={onEditorSave} stopAllAudio={stopAllAudio} storyData={storyData} isLoading={isLoading} setIsLoading={setIsLoading} fileErrorText={fileErrorText} setFileErrorText={setFileErrorText} isSaving={isSaving} />
        ) : (
          <ReportEditor onClose={closeModal} onSave={onEditorSave} disabled={isLoading || isSaving} />
        ))}
      <div className={`${accessToken ? "div72" : ""}`}>
        {shouldFetchChatSession && (
          <button
            onClick={() => {
              if (accessToken) {
                clearFromStorage()
                navigate(-1)
              }
            }}
            className="button-13"
          >
            <div>{t("doLater")}</div>
          </button>
        )}
        <HiddenRecorder />
        <div className={`${accessToken ? "div33-a" : "div33"} div9`}>
          {!showHomepage && (
            <ul className="div34">
              {chatHistory &&
                chatHistory?.map((chat, i) => (
                  <li key={i} className={`div34 div35 label1`}>
                    <div className={`div36 ${chat?.source === "user" && "div37"}`}>
                      <ChatMessage
                        botNameToDisplay={botNameToDisplay}
                        userType={chat?.source}
                        message={`${chat?.msg}`}
                        name={t("userName")}
                        recording={chat?.recording}
                        hasAppendix={chat?.recording}
                        appendixURL={chat?.appendixURL}
                        isTalking={chat.source === "bot" && !isStreamingComplete && i === chatHistory.length - 1}
                        handleOnStopSpeaking={() => handleOnStopSpeaking()}
                        handleOnSpeaking={() => {
                          handleOnSpeaking(chat?.msg, chat?.updated_at)
                        }}
                        isAnyPlaying={!!hasOverRideId || isTalking}
                        isPlaying={hasOverRideId === chat?.updated_at}
                        isStreamingComplete={isStreamingComplete}
                        setNotMute={setIsMute}
                        chatId={chat?.updated_at}
                      />
                    </div>
                    {!hasStartedListening && chatHistory[chatHistory?.length - 1].source === "user" && i === chatHistory?.length - 1 ? (
                      <div className="div57">
                        <div className="div58">
                          <div>{t("replyMsg")}</div>
                        </div>
                      </div>
                    ) : (
                      ""
                    )}
                  </li>
                ))}
            </ul>
          )}
          {showHomepage && (
            <>
              {activeFlowRoute &&
                (() => {
                  const prefixMap = {
                    [sessionFlowName.ListeningActivity]: "la_",
                    [sessionFlowName.ParentPerceptionSurvey]: "pppi_",
                    [sessionFlowName.General_Public_Voice]: "shiksha_samvad_",
                    [sessionFlowName.One_Million_Youth]: "shiksha_samvad_",
                    [sessionFlowName.Parent_Voice]: "shiksha_samvad_",
                    [sessionFlowName.ShikshaSamvad]: "shiksha_samvad_",
                    [sessionFlowName.DelhiShikshaSamvad]: "shiksha_samvad_",
                    [sessionFlowName.StudyTeacherInterview]: "shiksha_samvad_",
                    [sessionFlowName.OdishaYouth]: "shiksha_samvad_",
                    [sessionFlowName.OdishaYouthAI]: "shiksha_samvad_",
                    [sessionFlowName.TelanganaPTMPilot]: "shiksha_samvad_",
                    [sessionFlowName.StakeholderFGD]: "shiksha_samvad_",
                    [sessionFlowName.BiharStudentFGD]: "shiksha_samvad_",
                    [sessionFlowName.CommunityFGD]: "shiksha_samvad_",
                    [sessionFlowName.XylemX_entrepreneurship_development]: "shiksha_samvad_",
                    [sessionFlowName.PPPI_BOT_1]: "shiksha_samvad_",
                    [sessionFlowName.PPPI_Set_2]: "shiksha_samvad_",
                    [sessionFlowName.Bihar_PTM]: "shiksha_samvad_",
                    [sessionFlowName.Youth_21_25]: "youth_",
                    [sessionFlowName.Youth_12_20]: "youth_",
                    [sessionFlowName.Education_House_Conversation]: "education_house_conversation_",
                  }

                  const prefix = prefixMap[activeFlowRoute] || ""

                  const homePageHeading = [sessionFlowName.GuestDiscussion, sessionFlowName.SanjhiSikhiyaDiscussionBot].includes(activeFlowRoute) ? "homepageHeadingDiscussion" : "homepageHeading"

                  return (
                    <>
                      <div className="div10">
                        <h3 className="h3-1">
                          {t([`config.${activeFlowRoute}.${homePageHeading}` ,`config.default.${homePageHeading}`, `${prefix}${homePageHeading}`])}
                          <br />
                          {t([`config.${activeFlowRoute}.homepageHeading1`, `config.default.homepageHeading1`, `${prefix}homepageHeading1`])}
                        </h3>
                      </div>

                      <ul className="div11">
                        <li>{t([`config.${activeFlowRoute}.homepageList`, `config.default.homepageList`, `${prefix}homepageList`])}</li>
                        <li>{t([`config.${activeFlowRoute}.homepageList1`, `config.default.homepageList1`, `${prefix}homepageList1`])}</li>
                        <li>{t([`config.${activeFlowRoute}.homepageList2`, `config.default.homepageList2`, `${prefix}homepageList2`])}</li>
                      </ul>
                    </>
                  )
                })()}

              {chatHistory?.length > 0 && (
                <div className="div26">
                  <div className="div36 div12">
                    <ChatMessage
                      botNameToDisplay={botNameToDisplay}
                      userType={chatHistory[0]?.source}
                      message={`${chatHistory[0]?.msg}`}
                      name={t("userName")}
                      recording={chatHistory[0]?.recording}
                      hasAppendix={chatHistory[0]?.recording}
                      appendixURL={chatHistory[0]?.appendixURL}
                      isTalking={false}
                      handleOnStopSpeaking={() => handleOnStopSpeaking()}
                      handleOnSpeaking={() => {
                        handleOnSpeaking(chatHistory[0]?.msg, chatHistory[0]?.updated_at)
                      }}
                      isAnyPlaying={!!hasOverRideId || isTalking}
                      isPlaying={hasOverRideId === chatHistory[0]?.updated_at}
                      isStreamingComplete={isStreamingComplete}
                      setNotMute={setIsMute}
                      chatId={chatHistory[0]?.updated_at}
                    />
                  </div>
                </div>
              )}
            </>
          )}
          {isStreamingComplete && showFileInput && !showHomepage && !endStoryMutation.isPending && !isLoading && !isPdfDownloading && storyData?.id !== "" && !([sessionFlowName.GuestMiStory, sessionFlowName.SanjhiSikhiyaStoryBot].includes(activeFlowRoute) && accessToken) && (
            <>
              {activeFlowInfo && activeFlowInfo.image_config && (
                <div className="div13">
                  <ChatMessage
                    botNameToDisplay={botNameToDisplay}
                    userType="bot"
                    message={(() => {
                      const flow = activeFlowRoute
                      return flow && [sessionFlowName.GuestDiscussion, sessionFlowName.LoginDiscussion, sessionFlowName.SanjhiSikhiyaDiscussionBot, sessionFlowName.ListeningActivity].includes(flow) ? t("evidence") : t("evidenceStory")
                    })()}
                    isTalking={false}
                    handleOnStopSpeaking={() => handleOnStopSpeaking()}
                    handleOnSpeaking={() => {
                      const flow = activeFlowRoute
                      const message_to_use = flow && [sessionFlowName.GuestDiscussion, sessionFlowName.LoginDiscussion, sessionFlowName.SanjhiSikhiyaDiscussionBot, sessionFlowName.ListeningActivity].includes(flow) ? t("evidence") : t("evidenceStory")
                      handleOnSpeaking(message_to_use, "upload-img-id", { msg: message_to_use, updated_at: "upload-img-id", source: "bot" })
                    }}
                    isAnyPlaying={!!hasOverRideId || isTalking}
                    isPlaying={hasOverRideId === "upload-img-id"}
                    isStreamingComplete={isStreamingComplete}
                    setNotMute={setIsMute}
                    chatId={"upload-img-id"}
                    isStaticMessage={true}
                  />
                  <div className="div14">
                    <label className="clickable-label" htmlFor="file-upload">
                      <GrGallery className="icon-1" />
                      <span className="div16">{t("upload")}</span>
                      <input
                        id="file-upload"
                        type="file"
                        accept="image/jpeg, image/png, image/svg+xml, image/webp, image/heif, image/heic"
                        // multiple
                        onChange={e => {
                          setIsLoading(true)
                          handleMultipleUploads(e, storyData, files, sessionId, activeFlowInfo.image_config.max_images, activeFlowInfo.image_config.image_size_mb, activeFlowRoute)
                            .then(uploadedFiles => {
                              if (uploadedFiles && uploadedFiles.error) {
                                setFileErrorText(uploadedFiles.error)
                              }
                              if (uploadedFiles && uploadedFiles.files) {
                                setFiles(uploadedFiles.files)
                              }
                            })
                            .catch(error => {
                              console.error(error)
                              setFileErrorText(t("somethingWentWrong") || "Upload failed")
                            })
                            .finally(() => {
                              setIsLoading(false)
                            })
                        }}
                        onClick={e => {
                          if (files?.length >= 10) {
                            setFileErrorText(fileExceedText)
                          } else {
                            setFileErrorText("")
                          }
                        }}
                        disabled={isLoading || isImageUploading || (fileErrorText !== "" && fileErrorText !== fileSizeText && fileErrorText === fileExceedText)}
                        className="div17"
                      />
                    </label>
                  </div>
                  <div className="div18">
                    <p className="li-message">{t("photosLimitMsgDyn", { image_limit: activeFlowInfo.image_config.max_images })}</p>
                  </div>
                  {isImageUploading && (
                    <div className="div18">
                      <p className="li-3">{t("uploadLoadMsg")}</p>
                    </div>
                  )}

                  {files?.length > 0 ? (
                    <div className="div18">
                      <h4 className="h4-1">{t("uploadedFiles")}:</h4>
                      <ul>
                        {fileErrorText && <li className="li-1">{fileErrorText}</li>}
                        {files.map((file, index) => (
                          <li key={index} className="li-2">
                            {file.name.slice(0, 20)}
                            {file.name.length > 20 && "..."}
                            <button
                              className="button-1"
                              onClick={() => {
                                setFiles(files.filter(f => f.id !== file.id))
                                partialMediaUpdate(file?.id, false)
                              }}
                            >
                              <RxCross2 />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <div className="div18">
                      <ul>{fileErrorText && <li className="li-1">{fileErrorText}</li>}</ul>
                    </div>
                  )}
                </div>
              )}

              {![sessionFlowName.ParentPerceptionSurvey].includes(activeFlowRoute) && (
                <div className="div19">
                  <ChatMessage
                    botNameToDisplay={botNameToDisplay}
                    userType="bot"
                    message={activeFlowRoute && [sessionFlowName.GuestDiscussion, sessionFlowName.LoginDiscussion, sessionFlowName.SanjhiSikhiyaDiscussionBot].includes(activeFlowRoute) ? t("reportText") : activeFlowRoute && [sessionFlowName.ListeningActivity].includes(activeFlowRoute) ? t("reportFeedbackText") : isYouthFlow ? t("youth_storyText") : isEducationHouseConversationFlow ? t("education_house_conversation_storyText") : t("storyText")}
                    isTalking={false}
                    handleOnStopSpeaking={() => handleOnStopSpeaking()}
                    handleOnSpeaking={() => {
                      const message_to_use = activeFlowRoute && [sessionFlowName.GuestDiscussion, sessionFlowName.LoginDiscussion, sessionFlowName.SanjhiSikhiyaDiscussionBot].includes(activeFlowRoute) ? t("reportText") : activeFlowRoute && [sessionFlowName.ListeningActivity].includes(activeFlowRoute) ? t("reportFeedbackText") : isYouthFlow ? t("youth_storyText") : isEducationHouseConversationFlow ? t("education_house_conversation_storyText") : t("storyText")
                      console.log("message_to_use", message_to_use)
                      handleOnSpeaking(message_to_use, "download-story-id", { msg: message_to_use, updated_at: "download-story-id", source: "bot" })
                    }}
                    isAnyPlaying={!!hasOverRideId || isTalking}
                    isPlaying={hasOverRideId === "download-story-id"}
                    isStreamingComplete={isStreamingComplete}
                    setNotMute={setIsMute}
                    chatId={"download-story-id"}
                    isStaticMessage={true}
                  />
                  {!projectId && (
                    <div className="div20">
                      <button
                        className="clickable-button"
                        onClick={() => {
                          if (sessionId) {
                            pdfDownloadSidebar(sessionId)
                          }
                        }}
                        disabled={isLoading || isPdfDownloading}
                      >
                        <div className="download-story-div">
                          <FiDownload className="icon-1" />
                          <span className="div16" ref={endPageToScrollRef}>
                            {activeFlowRoute && [sessionFlowName.GuestDiscussion, sessionFlowName.ListeningActivity, sessionFlowName.LoginDiscussion, sessionFlowName.SanjhiSikhiyaDiscussionBot].includes(activeFlowRoute) ? t("downloadReportText") : isYouthFlow ? t("youth_downloadStoryText") : isEducationHouseConversationFlow ? t("education_house_conversation_downloadReportText") : t("downloadStoryText")}
                          </span>
                        </div>
                      </button>

                      {triggerDownload && isPdfDownloading && !isLoading && downloadPdf()}
                    </div>
                  )}
                  <div className="div20">
                    <button className="clickable-button" onClick={openModal} disabled={isLoading || isPdfDownloading}>
                      <div className="download-story-div">
                        <MdEdit className="icon-1" />
                        <span className="div16" ref={endPageToScrollRef}>
                          {activeFlowRoute && [sessionFlowName.GuestDiscussion, sessionFlowName.ListeningActivity, sessionFlowName.LoginDiscussion, sessionFlowName.SanjhiSikhiyaDiscussionBot].includes(activeFlowRoute) ? t("editReportText") : isYouthFlow ? t("youth_editReportText") : isEducationHouseConversationFlow ? t("education_house_conversation_editReportText") : t("editStoryText")}
                        </span>
                      </div>
                    </button>
                  </div>
                  {projectId && (
                    <div className="div20">
                      <button
                        className="clickable-button"
                        onClick={async () => {
                          if (projectId) {
                            setIsLoading(true)
                            await updateReflectionStatusApi(projectId, "completed", activeFlowRoute, accessToken)
                          } else {
                            window.location.reload()
                          }
                        }}
                        disabled={isLoading || isPdfDownloading}
                      >
                        <div className="download-story-div">
                          <AiOutlineEye className="icon-1" />
                          <span className="div16" ref={endPageToScrollRef}>
                            {t("viewStoryText")}
                          </span>
                        </div>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
          {llmError && llmError !== "" && (
            <>
              <p className="error-para">{llmError}</p>
              <div className="div20">
                <button
                  className="clickable-button"
                  onClick={async () => {
                    setIsLoading(true)
                    await callEndStory(true)
                  }}
                  disabled={isLoading || isPdfDownloading}
                >
                  <div className="download-story-div">
                    <TbReload className="icon-1" />
                    <span className="div16" ref={endPageToScrollRef}>
                      {FLOW_CONFIG[activeFlowRoute] ? t(FLOW_CONFIG[activeFlowRoute].storyActions?.downloadReportText) : t("reDownloadStoryText")}
                    </span>
                  </div>
                </button>

                {triggerDownload && isPdfDownloading && !isLoading && downloadPdf()}
              </div>
            </>
          )}
          <div id="last-chat-boundary" className="div38" style={{ paddingBottom: shouldShowMCQ ? "220px" : "80px" }} />
        </div>
        <Notification />

        {(!showFileInput || showFileInput === null) && !isLoading && !endStoryMutation.isPending && (llmError === "" || !llmError) && Array.isArray(chatHistory) && chatHistory.some(item => item && Object.keys(item).length > 0) && (
          <div className="chat-bottom-docked-container">
            {shouldShowMCQ && (
              <MultipleChoiceQuestions
                validations={activeValidations}
                question={activeBotMessage}
                onSubmit={handleMcqSubmit}
                disabled={isFetchingData || isSubmittingMcqRef.current}
                language={chatLanguage}
                submissionError={mcqSubmissionError}
              />
            )}
            <form
              className="form-1 chat-input-row"
              onSubmit={event => {
                if (!hasStartedListening && !isFetchingData && !shouldShowMCQ && !isSubmittingMcqRef.current) {
                  handleSendMessage(event)
                }
              }}
              autoComplete="off"
            >
              {/* Mic button on the left */}
              <button
                type="button"
                aria-label={hasStartedRecording ? "stopRecording" : "startRecording"}
                aria-pressed={hasStartedRecording}
                onClick={hasStartedRecording ? stopRecording : startRecording}
                disabled={isFetchingData || shouldShowMCQ || isSubmittingMcqRef.current}
                className={`mic-btn ${hasStartedRecording ? "mic-recording" : "mic-idle"}`}
              >
                {hasStartedRecording ? <FaRegStopCircle /> : <FaMicrophone />}
              </button>

              {/* Text area in the middle */}
              <div className="textarea-wrapper relative">
                <textarea
                  id="textBoxID"
                  className={`input-2 input-1 ${isFetchingData ? "min-h-[68px] sm:min-h-0 py-0" : ""}`}
                  style={{ alignContent: isFetchingData ? "normal" : "center" }}
                  onChange={handleOnInputText}
                  placeholder={
                    shouldShowMCQ
                      ? "Please choose an option above"
                      : hasStartedRecording
                      ? t("placeholder1")
                      : isFetchingData
                      ? t("placeholder2")
                      : t("placeholder3")
                  }
                  name="message-box"
                  value={textMessage}
                  autoFocus={false}
                  disabled={hasStartedRecording || isFetchingData || strandStep >= stateMachineLength || shouldShowMCQ || isSubmittingMcqRef.current}
                  ref={textAreaRef}
                  onInput={e => {
                    e.target.style.height = "auto"
                    const maxHeight = 150
                    if (e.target.scrollHeight > maxHeight) {
                      e.target.style.height = `${maxHeight}px`
                      e.target.style.overflowY = "scroll"
                    } else {
                      e.target.style.height = `${e.target.scrollHeight}px`
                      e.target.style.overflowY = "hidden"
                    }
                  }}
                  onFocus={() => {
                    setTimeout(() => {
                      handleScrollToView()
                      if (textAreaRef.current) {
                        textAreaRef.current.scrollIntoView({
                          behavior: "smooth",
                          block: "center",
                        })
                      }
                    }, 300)
                  }}
                  onKeyDown={e => {
                    if (e.key === "Enter") {
                      if (e.shiftKey) {
                        e.preventDefault()
                        e.target.form.requestSubmit()
                        setTimeout(() => {
                          e.target.value = ""
                        }, 0)
                      }
                    }
                  }}
                />
                {hasStartedRecording && (
                  <div className="absolute bottom-3 right-3 flex items-center space-x-1 text-red-600 text-sm font-medium pointer-events-none">
                    <FaCircle className="text-red-500 animate-pulse text-xs" />
                    <span>{formatTime(seconds)}</span>
                  </div>
                )}
              </div>
              <button
                type="submit"
                aria-label={"sendMessage"}
                disabled={!textMessage.trim() || hasStartedRecording || isFetchingData || shouldShowMCQ || isSubmittingMcqRef.current}
                className="send-btn"
              >
                <MdSend />
              </button>
            </form>
          </div>
        )}
      </div>
    </>
  )
}

export default DynamicVoiceChat

function ChatMessage({ userType, message, name, recording, handleOnSpeaking, handleOnStopSpeaking, isPlaying, botNameToDisplay, isStreamingComplete, setNotMute, chat, staticMessage, chatId }) {
  const setDidUserMute = useChatDataSessionStore(state => state.setDidUserMute)
  let sanitizedContent = DOMPurify.sanitize(message)
  return (
    <div className="div41">
      {userType === "bot" && (
        <div className="div42">
          <div className={`${userType === "bot" ? "div43" : "div44"} div45`}>
            <MdAccountCircle />
          </div>
          <div className="div46">
            {userType === "bot" && isPlaying && (
              <button
                className={`button-10 button-3`}
                onClick={() => {
                  // User turned audio OFF: persist the preference so no further
                  // TTS API calls are made for this session.
                  setDidUserMute(true)
                  handleOnStopSpeaking()
                }}
                disabled={!isStreamingComplete}
              >
                <HiMiniSpeakerWave />
              </button>
            )}

            {userType === "bot" && !isPlaying && (
              <button
                className={`button-11 button-3`}
                onClick={() => {
                  // User turned audio ON: clear the mute preference so TTS resumes.
                  setDidUserMute(false)
                  setNotMute(false)
                  handleOnSpeaking(message, chat?.updated_at, staticMessage, true)
                }}
                disabled={!isStreamingComplete}
              >
                <HiMiniSpeakerXMark />
              </button>
            )}
          </div>
        </div>
      )}
      <div className={`${userType === "user" ? "div47" : "div48"}`}>
        <div className={`div36 ${userType === "user" && "div37"}`}>
          {userType === "user" && (
            <div className={`div49`}>
              <MdAccountCircle />
            </div>
          )}
          {userType === "bot" ? botNameToDisplay : name}
        </div>
        {!!message && !!recording && (
          <div className={` ${userType === "bot" ? "div53" : "div54"} div50`}>
            <WaveSurferPlayer url={recording?.result} {...default_wave_surfer_config} />
          </div>
        )}
        <div className={` ${userType === "bot" ? "div53" : "div54"} div52 custom-voice-chat-chats`} id={chatId}>
          <ReactMarkdown children={sanitizedContent} remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeRaw]} className="prose max-w-none" />
        </div>
      </div>
    </div>
  )
}
